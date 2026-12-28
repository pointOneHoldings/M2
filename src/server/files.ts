/** Customer files: a database row that says who owns it, and the stored bytes behind it. */
import "server-only";
import { and, eq, ne, type SQL } from "drizzle-orm";
import type { CadFormat } from "@/contracts/cad";
import { db, files, type Queryable } from "@/db";
import { storage } from "./storage";

export const MAX_CAD_BYTES = 50 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 50 * 1024 * 1024;

const CAD_EXTENSIONS: Record<string, CadFormat> = { dxf: "dxf", step: "step", stp: "step" };

/** Null when the store doesn't accept this kind of file. */
export function cadFormatOf(fileName: string): CadFormat | null {
  const extension = fileName.toLowerCase().match(/.\.([a-z]+)$/)?.[1] ?? "";
  return Object.hasOwn(CAD_EXTENSIONS, extension) ? CAD_EXTENSIONS[extension] : null;
}

const KINDS = {
  dxf: { purpose: "cad", contentType: "application/octet-stream", maxBytes: MAX_CAD_BYTES },
  step: { purpose: "cad", contentType: "application/octet-stream", maxBytes: MAX_CAD_BYTES },
  glb: { purpose: "preview_glb", contentType: "model/gltf-binary", maxBytes: MAX_PREVIEW_BYTES },
  svg: { purpose: "preview_svg", contentType: "image/svg+xml", maxBytes: MAX_PREVIEW_BYTES },
} as const;

/** Records a file and returns where to PUT it. Call `confirmUpload` once it's there. */
export async function startUpload(
  input: { ownerId: string; name: string; extension: keyof typeof KINDS },
  tx: Queryable = db(),
) {
  const { purpose, contentType, maxBytes } = KINDS[input.extension];
  // The key never contains the customer's file name.
  const storageKey = `${purpose}/${crypto.randomUUID()}.${input.extension}`;
  const upload = await storage().signUpload({ key: storageKey, contentType, maxBytes });
  const [file] = await tx
    .insert(files)
    .values({ ownerId: input.ownerId, name: input.name, purpose, storageKey, contentType })
    .returning();
  return { file, upload };
}

/** Marks a customer's file as uploaded after checking that it is really there. Null if it isn't. */
export const confirmUpload = (input: { fileId: string; ownerId: string }) =>
  confirm(and(eq(files.id, input.fileId), eq(files.ownerId, input.ownerId))!);

/**
 * The same for a preview, without checking the owner: a guest may have signed in while the CAD
 * reader was working, which gives their files to the account. Never pass an id from the browser.
 */
export const confirmPreview = (fileId: string) =>
  confirm(and(eq(files.id, fileId), ne(files.purpose, "cad"))!);

async function confirm(where: SQL) {
  const [file] = await db().select().from(files).where(where);
  if (!file || file.uploadedAt) return file ?? null;
  const stored = await storage().head(file.storageKey);
  if (!stored || stored.sizeBytes === 0) return null;
  const [confirmed] = await db()
    .update(files)
    .set({ sizeBytes: stored.sizeBytes, uploadedAt: new Date() })
    .where(eq(files.id, file.id))
    .returning();
  return confirmed;
}

/** A short-lived link. Check that the person may see the file before calling this. */
export const downloadUrl = (file: { storageKey: string }) =>
  storage().signDownload({ key: file.storageKey });
