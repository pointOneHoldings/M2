"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { partConfigurationSchema, type PartConfiguration } from "@/contracts/configuration";
import { db, parts } from "@/db";
import { ownedPart } from "@/features/parts";
import { getCurrentUser } from "@/server/session";

/**
 * Remembers the customer's choices, so they can leave and come back. An action, because the
 * browser sends those one at a time: the last choice made is the last one saved.
 */
export async function saveChoices(partId: string, configuration: PartConfiguration) {
  const id = z.uuid().parse(partId);
  const parsed = partConfigurationSchema.parse(configuration);
  const user = await getCurrentUser();
  if (!user) return;
  await db().update(parts).set({ configuration: parsed }).where(ownedPart(id, user.id));
  // Otherwise the browser's Back button would bring back a page with the old choices.
  revalidatePath(`/parts/${id}`);
}
