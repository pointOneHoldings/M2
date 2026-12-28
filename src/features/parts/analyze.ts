/** Sends an uploaded file to the CAD reader and saves what it says. */
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { CadResponse, LengthUnit } from "@/contracts/cad";
import { db, files, parts, quotes } from "@/db";
import { readCadFile } from "@/server/cad-reader";
import { confirmUpload, downloadUrl, startUpload } from "@/server/files";
import { storage } from "@/server/storage";
import type { PartView } from "./part";
import { getPart, isStalled, ownedPart, toPartView } from "./queries";

/**
 * Analyzes a part and returns it. Asking again is safe: a finished part is returned as it is,
 * unless `units` differs from what was used, and one being analyzed is left alone.
 *
 * Returns null if the part isn't this owner's, "not_uploaded" if its file never arrived, and
 * "already_quoted" if new units would change the size behind a price the customer already has.
 */
export async function analyzePart(input: {
  partId: string;
  ownerId: string;
  units?: LengthUnit;
}): Promise<PartView | "not_uploaded" | "already_quoted" | null> {
  const { partId, ownerId, units } = input;
  const [part] = await db().select().from(parts).where(ownedPart(partId, ownerId));
  if (!part) return null;
  const measured = part.status === "ready" && part.analysis;
  if (measured && (!units || units === measured.units.used)) return toPartView(part);

  const source = await confirmUpload({ fileId: part.sourceFileId, ownerId });
  if (!source?.sizeBytes) return "not_uploaded";

  const claimed = await claim({ partId, ownerId, units });
  if (!claimed) return getPart(partId, ownerId);
  if (claimed === "already_quoted") return claimed;

  const result = await measure(claimed, { ...source, sizeBytes: source.sizeBytes });
  const [saved] = await db()
    .update(parts)
    .set(result)
    .where(
      and(
        eq(parts.id, partId),
        eq(parts.status, "analyzing"),
        eq(parts.updatedAt, claimed.updatedAt),
      ),
    )
    .returning();
  // A newer analysis took over, so these previews belong to nobody.
  const unused = saved ? claimed : result;
  await deletePreviews([unused.glbFileId, unused.svgFileId]);
  return saved ? toPartView(saved) : getPart(partId, ownerId);
}

/**
 * Marks the part as being analyzed, so that only one request does it. The start time in
 * `updatedAt` marks the result as belonging to that request. Null if there's nothing to do.
 */
function claim(input: { partId: string; ownerId: string; units?: LengthUnit }) {
  return db().transaction(async (tx) => {
    const [part] = await tx
      .select()
      .from(parts)
      .where(ownedPart(input.partId, input.ownerId))
      .for("update");
    if (!part) return null;
    if (part.status === "analyzing" && !isStalled(part)) return null;
    // Otherwise a part could be priced small, resized, and bought at the small price.
    const quoted = await tx.select().from(quotes).where(eq(quotes.partId, part.id)).limit(1);
    if (quoted.length > 0) return "already_quoted";
    const [claimed] = await tx
      .update(parts)
      .set({
        status: "analyzing",
        updatedAt: new Date(),
        error: null,
        unitsOverride: input.units ?? part.unitsOverride,
      })
      .where(eq(parts.id, part.id))
      .returning();
    return claimed;
  });
}

type PartRow = typeof parts.$inferSelect;
type Measured = Pick<
  PartRow,
  "status" | "analysis" | "error" | "readerVersion" | "analyzedAt" | "glbFileId" | "svgFileId"
>;

async function measure(
  part: PartRow,
  source: typeof files.$inferSelect & { sizeBytes: number },
): Promise<Measured> {
  const { ownerId } = part;
  const targets: { file: { id: string } }[] = [];
  let response: CadResponse;
  const kept: Record<"glb" | "svg", string | null> = { glb: null, svg: null };
  try {
    const [url, glb, svg] = await Promise.all([
      downloadUrl(source),
      startUpload({ ownerId, name: `${part.name}.glb`, extension: "glb" }),
      startUpload({ ownerId, name: `${part.name}.svg`, extension: "svg" }),
    ]);
    targets.push(glb, svg);
    response = await readCadFile({
      requestId: part.id,
      file: { url, name: source.name, format: part.format, sizeBytes: source.sizeBytes },
      unitsOverride: part.unitsOverride,
      previews: { glb: glb.upload, svg: svg.upload },
    });
    if (response.status === "ok") {
      const { previews } = response.analysis;
      const [glbFile, svgFile] = await Promise.all([
        previews.glb ? confirmUpload({ fileId: glb.file.id, ownerId }) : null,
        previews.svg ? confirmUpload({ fileId: svg.file.id, ownerId }) : null,
      ]);
      kept.glb = glbFile?.id ?? null;
      kept.svg = svgFile?.id ?? null;
    }
  } catch (error) {
    console.error("Analysis failed", part.id, error);
    await deletePreviews(targets.map((target) => target.file.id));
    return failed(null, {
      code: "internal",
      message: "We couldn't read this file just now. Please try again.",
      retryable: true,
    });
  }
  await deletePreviews(
    targets.map((target) => target.file.id).filter((id) => id !== kept.glb && id !== kept.svg),
  );
  if (response.status === "error") return failed(response.readerVersion, response.error);
  return {
    status: "ready",
    analysis: response.analysis,
    error: null,
    readerVersion: response.readerVersion,
    analyzedAt: new Date(),
    glbFileId: kept.glb,
    svgFileId: kept.svg,
  };
}

const failed = (readerVersion: string | null, error: NonNullable<PartRow["error"]>): Measured => ({
  status: "failed",
  analysis: null,
  error,
  readerVersion,
  analyzedAt: new Date(),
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
