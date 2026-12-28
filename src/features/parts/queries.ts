import "server-only";
import { and, count, desc, eq, ilike, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { db, files, parts } from "@/db";
import type { PartView } from "./part";

type PartRow = typeof parts.$inferSelect;

const ANALYSIS_STALE_MS = 2 * 60_000;

/** True when an analysis has run so long that it must have been cut off, as by a deploy. */
export const isStalled = (part: Pick<PartRow, "status" | "analysisStartedAt">) =>
  part.status === "analyzing" &&
  (part.analysisStartedAt?.getTime() ?? 0) < Date.now() - ANALYSIS_STALE_MS;

export const PARTS_PER_PAGE = 24;

/** A parts id from a URL, or null if it can't be one. Postgres throws on a malformed uuid. */
export const parsePartId = (value: string) => z.uuid().safeParse(value).data ?? null;

export const ownedPart = (partId: string, ownerId: string) =>
  and(eq(parts.id, partId), eq(parts.ownerId, ownerId), isNull(parts.archivedAt));

export async function getPart(input: {
  partId: string;
  ownerId: string;
  /** For a part that's gone from the library but may still be in the cart. */
  evenIfRemoved?: boolean;
}): Promise<PartView | null> {
  const { partId, ownerId, evenIfRemoved } = input;
  const owned = and(eq(parts.id, partId), eq(parts.ownerId, ownerId));
  const [row] = await db()
    .select()
    .from(parts)
    .where(evenIfRemoved ? owned : ownedPart(partId, ownerId));
  return row ? toPartView(row) : null;
}

/** The parts library, newest first. Leaves out uploads that never finished. */
export async function listParts(input: { ownerId: string; search: string; page: number }) {
  const pattern = `%${input.search.replace(/[\\%_]/g, "\\$&")}%`;
  const where = and(
    eq(parts.ownerId, input.ownerId),
    isNull(parts.archivedAt),
    ne(parts.status, "uploading"),
    input.search ? ilike(parts.name, pattern) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db()
      .select()
      .from(parts)
      .where(where)
      .orderBy(desc(parts.createdAt), desc(parts.id))
      .limit(PARTS_PER_PAGE)
      .offset((input.page - 1) * PARTS_PER_PAGE),
    db().select({ total: count() }).from(parts).where(where),
  ]);
  return { parts: rows.map(toPartView), total };
}

/** The stored file behind a part's preview. */
export async function getPreviewFile(input: {
  partId: string;
  kind: "glb" | "svg";
  /** Null for an admin, who may see every part. */
  ownerId: string | null;
}) {
  const fileId = input.kind === "glb" ? parts.glbFileId : parts.svgFileId;
  const [row] = await db()
    .select({ storageKey: files.storageKey })
    .from(parts)
    .innerJoin(files, eq(files.id, fileId))
    .where(
      and(
        eq(parts.id, input.partId),
        input.ownerId === null ? undefined : eq(parts.ownerId, input.ownerId),
      ),
    );
  return row ?? null;
}

/**
 * The address of a part's preview. It stays the same until the part is analyzed again, so
 * browsers can keep the picture, and it checks who is asking each time.
 */
export function previewUrl(
  part: Pick<PartRow, "id" | "glbFileId" | "svgFileId">,
  kind: "glb" | "svg",
) {
  const fileId = kind === "glb" ? part.glbFileId : part.svgFileId;
  return fileId && `/api/parts/${part.id}/preview/${kind}?v=${fileId}`;
}

export function toPartView(row: PartRow): PartView {
  const base = {
    id: row.id,
    name: row.name,
    format: row.format,
    removed: row.archivedAt !== null,
    configuration: row.configuration,
    glbUrl: previewUrl(row, "glb"),
    svgUrl: previewUrl(row, "svg"),
  };
  if (row.status === "ready" && row.analysis)
    return {
      ...base,
      status: "ready",
      analysis: row.analysis,
      measuredAt: row.analyzedAt?.toISOString() ?? "",
      error: null,
    };

  if (row.status !== "failed" && row.status !== "ready" && !isStalled(row))
    return { ...base, status: row.status, analysis: null, error: null };
  return { ...base, status: "failed", analysis: null, error: customerError(row.error) };
}

/** Only the file's own problems are worded for customers. The rest are ours to look into. */
function customerError(error: PartRow["error"]) {
  if (error?.code.startsWith("file_"))
    return { message: error.message, retryable: error.retryable };
  // A bad secret or request is our mistake, and trying again works once it's fixed.
  const ours = error?.code === "unauthorized" || error?.code === "invalid_request";
  const retryable = !error || ours || error.retryable;
  const what =
    error?.code === "timeout"
      ? "This file took too long to read."
      : "We couldn't read this file just now.";
  return {
    message: `${what} ${retryable ? "Please try again." : "You can ask us for a quote instead."}`,
    retryable,
  };
}
