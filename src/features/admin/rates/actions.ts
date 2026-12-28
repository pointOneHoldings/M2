"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/server/session";
import { draftErrors, rateDraftSchema, type DraftErrors, type RateDraft } from "./draft";
import { saveRateCard } from "./store";

export async function saveRates(
  draft: RateDraft,
  activeCardId: string | null,
): Promise<{ errors: DraftErrors } | { conflict: true }> {
  const admin = await requireAdmin();
  const cardId = z.uuid().nullable().parse(activeCardId);
  const parsed = rateDraftSchema.safeParse(draft);
  if (!parsed.success) return { errors: draftErrors(parsed.error) };
  const result = await saveRateCard(parsed.data, { activeCardId: cardId, adminId: admin.id });
  if ("conflict" in result) return result;
  redirect("/admin/rates?saved=1");
}
