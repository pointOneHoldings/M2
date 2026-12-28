"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, parts } from "@/db";
import { cadFormatOf, MAX_CAD_BYTES, startUpload } from "@/server/files";
import { getCurrentUser, getOrCreateOwnerId } from "@/server/session";
import type { UploadTarget } from "@/server/storage/types";
import { MAX_FILES_AT_ONCE } from "./part";
import { ownedPart } from "./queries";

const newFiles = z
  .array(z.object({ name: z.string().min(1).max(255), sizeBytes: z.number().int().positive() }))
  .min(1)
  .max(MAX_FILES_AT_ONCE);

export type StartedUpload = { partId: string; upload: UploadTarget } | { error: string };

/** Creates a part for each file and says where to upload it. Answers in the same order. */
export async function startParts(input: z.input<typeof newFiles>): Promise<StartedUpload[]> {
  const accepted = newFiles
    .parse(input)
    .map((file) => ({ ...file, format: cadFormatOf(file.name) }));
  // Don't make a guest of someone whose files we can't take.
  const usable = accepted.some((file) => file.format && file.sizeBytes <= MAX_CAD_BYTES);
  const ownerId = usable ? await getOrCreateOwnerId() : "";

  return Promise.all(
    accepted.map(async ({ name, sizeBytes, format }) => {
      if (!format)
        return { error: "We can read STEP, STP and DXF files. Export it as one of those." };
      if (sizeBytes > MAX_CAD_BYTES) return { error: "This file is over the 50 MB limit." };
      return db().transaction(async (tx) => {
        const { file, upload } = await startUpload({ ownerId, name, extension: format }, tx);
        const [part] = await tx
          .insert(parts)
          .values({
            ownerId,
            name: name.replace(/\.[^.]+$/, "").slice(0, 100),
            format,
            sourceFileId: file.id,
          })
          .returning({ id: parts.id });
        return { partId: part.id, upload };
      });
    }),
  );
}

const partName = z.string().trim().min(1, "Enter a name").max(100);

export async function renamePart(partId: string, name: string): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  const id = z.uuid().parse(partId);
  const parsed = partName.safeParse(name);
  if (!parsed.success) return { error: "Enter a name of up to 100 characters." };
  if (!user) return { error: "This part is no longer in your library." };
  // Only a ready part: `updatedAt` belongs to the analysis while one is running.
  const renamed = await db()
    .update(parts)
    .set({ name: parsed.data })
    .where(and(ownedPart(id, user.id), eq(parts.status, "ready")))
    .returning({ id: parts.id });
  if (renamed.length === 0) return { error: "This part is no longer in your library." };
  revalidatePath("/parts");
  return {};
}

/** Hides the part from the library. Carts and orders keep pointing at it. */
export async function removePart(partId: string) {
  const user = await getCurrentUser();
  if (!user) return;
  await db()
    .update(parts)
    .set({ archivedAt: new Date() })
    .where(ownedPart(z.uuid().parse(partId), user.id));
  revalidatePath("/parts");
}
