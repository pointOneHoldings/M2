/** Sends an uploaded file to the CAD reader and saves what it says. */
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { LengthUnit } from "@/contracts/cad";
import { customQuoteRequests, db, files, parts, quotes } from "@/db";
import { readCadFile } from "@/server/cad-reader";
import { confirmPreview, confirmUpload, downloadUrl, startUpload } from "@/server/files";
import { storage } from "@/server/storage";
import type { PartView } from "./part";
import { getPart, isStalled, ownedPart, toPartView } from "./queries";

type PartRow = typeof parts.$inferSelect;

export type AnalysisProblem =
  | "not_found"
  /** The file never arrived. */
  | "not_uploaded"
  /** New units would change the size behind a price or an open quote request. */
  | "already_quoted"
  /** The file couldn't be read with new units, so the part was left as it was. */
  | "units_failed";

/**
 * Analyzes a part and returns it. Asking again is safe: a finished part is returned as it is,
 * unless `units` differs from what was used, and one being analyzed is left alone.
 */
export async function analyzePart(input: {
  partId: string;
  ownerId: string;
  units?: LengthUnit;
}): Promise<PartView | AnalysisProblem> {
  const { partId, ownerId, units } = input;
  const [part] = await db().select().from(parts).where(ownedPart(partId, ownerId));
  if (!part) return "not_found";
  if (part.status === "ready" && part.analysis && (!units || units === part.analysis.units.used))
    return toPartView(part);

  const source = await confirmUpload({ fileId: part.sourceFileId, ownerId });
  if (!source?.sizeBytes) return "not_uploaded";

  const claim = await claimAnalysis({ partId, ownerId, units });
  if (claim === "already_quoted") return claim;
  if (!claim) return (await getPart({ partId, ownerId })) ?? "not_found";

  const { before, startedAt } = claim;
  const unitsOverride = units ?? before.unitsOverride;
  const result = await measure({ ...before, unitsOverride }, source, source.sizeBytes);

  // Good measurements are worth more than a failed attempt to correct their units.
  const undo = result.status === "failed" && before.analysis !== null;
  // By id alone: a guest may have signed in meanwhile, which gives the part to their account.
  const [saved] = await db()
    .update(parts)
    .set(undo ? { status: "ready", unitsOverride: before.unitsOverride, error: null } : result)
    .where(and(eq(parts.id, partId), eq(parts.analysisStartedAt, startedAt)))
    .returning();
  if (undo) return "units_failed";
  // If a newer analysis took over, these previews belong to nobody.
  const unused = saved ? before : result;
  await deletePreviews([unused.glbFileId, unused.svgFileId]);
  return saved ? toPartView(saved) : ((await getPart({ partId, ownerId })) ?? "not_found");
}

/**
 * Marks the part as being analyzed, so that only one request does it, and returns the part as
 * it was. Null if someone else is already on it.
 */
function claimAnalysis(input: { partId: string; ownerId: string; units?: LengthUnit }) {
  return db().transaction(async (tx) => {
    const [part] = await tx
      .select()
      .from(parts)
      .where(ownedPart(input.partId, input.ownerId))
      .for("update");
    if (!part || (part.status === "analyzing" && !isStalled(part))) return null;

    // Otherwise a part could be priced small, resized, and bought at the small price.
    if (part.analysis) {
      const [quote] = await tx
        .select({ id: quotes.id })
        .from(quotes)
        .where(eq(quotes.partId, part.id))
        .limit(1);
      if (quote || (await openQuoteRequest(part.id, tx))) return "already_quoted";
    }

    const startedAt = new Date();
    await tx
      .update(parts)
      .set({
        status: "analyzing",
        analysisStartedAt: startedAt,
        error: null,
        unitsOverride: input.units ?? part.unitsOverride,
      })
      .where(eq(parts.id, part.id));
    return { before: part, startedAt };
  });
}

/** The custom quote request a person still has to answer, if there is one. */
export async function openQuoteRequest(partId: string, tx: Pick<ReturnType<typeof db>, "select">) {
  const [request] = await tx
    .select({ id: customQuoteRequests.id })
    .from(customQuoteRequests)
    .where(
      and(
        eq(customQuoteRequests.partId, partId),
        inArray(customQuoteRequests.status, ["new", "in_review"]),
      ),
    )
    .limit(1);
  return request ?? null;
}

type Measured = Pick<
  PartRow,
  "status" | "analysis" | "error" | "readerVersion" | "analyzedAt" | "glbFileId" | "svgFileId"
>;

/** Never throws: whatever goes wrong becomes a failed part. */
async function measure(
  part: PartRow,
  source: { storageKey: string; name: string },
  sizeBytes: number,
): Promise<Measured> {
  const { ownerId } = part;
  const uploaded: string[] = [];
  try {
    const [url, glb, svg] = await Promise.all([
      downloadUrl(source),
      startUpload({ ownerId, name: `${part.name}.glb`, extension: "glb" }),
      startUpload({ ownerId, name: `${part.name}.svg`, extension: "svg" }),
    ]);
    uploaded.push(glb.file.id, svg.file.id);
    const response = await readCadFile({
      requestId: part.id,
      file: { url, name: source.name, format: part.format, sizeBytes },
      unitsOverride: part.unitsOverride,
      previews: { glb: glb.upload, svg: svg.upload },
    });
    if (response.status === "error") {
      await deletePreviews(uploaded);
      return failed(response.error, response.readerVersion);
    }
    const { previews } = response.analysis;
    const [glbFile, svgFile] = await Promise.all([
      previews.glb ? confirmPreview(glb.file.id) : null,
      previews.svg ? confirmPreview(svg.file.id) : null,
    ]);
    const kept = [glbFile?.id, svgFile?.id];
    await deletePreviews(uploaded.filter((id) => !kept.includes(id)));
    return {
      status: "ready",
      analysis: response.analysis,
      error: null,
      readerVersion: response.readerVersion,
      analyzedAt: new Date(),
      glbFileId: glbFile?.id ?? null,
      svgFileId: svgFile?.id ?? null,
    };
  } catch (error) {
    console.error("Analysis failed", part.id, error);
    await deletePreviews(uploaded);
    return failed({ code: "internal", message: "The analysis failed.", retryable: true });
  }
}

const failed = (
  error: NonNullable<PartRow["error"]>,
  readerVersion: string | null = null,
): Measured => ({
  status: "failed",
  analysis: null,
  error,
  readerVersion,
  analyzedAt: null,
  glbFileId: null,
  svgFileId: null,
});

/** Tidying up must not fail an analysis that worked, so problems are only logged. */
async function deletePreviews(ids: (string | null)[]) {
  const fileIds = ids.filter((id) => id !== null);
  if (fileIds.length === 0) return;
  try {
    const deleted = await db().delete(files).where(inArray(files.id, fileIds)).returning();
    await Promise.all(deleted.map((file) => storage().delete(file.storageKey)));
  } catch (error) {
    console.error("Could not delete old previews", fileIds, error);
  }
}
