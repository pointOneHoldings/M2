"use server";

import { and, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  partConfigurationSchema,
  quantitySchema,
  type PartConfiguration,
} from "@/contracts/configuration";
import { customQuoteRequests, db, parts } from "@/db";
import { announceRequest } from "@/features/custom-quotes";
import { openQuoteRequest } from "@/features/parts/analyze";
import { getPart, ownedPart } from "@/features/parts/queries";
import { getPartOptions, priceConfiguration } from "@/features/pricing";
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

const requestSchema = z.object({
  partId: z.uuid(),
  configuration: partConfigurationSchema.nullable(),
  quantity: quantitySchema,
  contactName: z.string().trim().min(1).max(100),
  contactEmail: z.email().max(200),
  message: z.string().trim().max(2000),
});

export type QuoteRequestInput = z.input<typeof requestSchema>;

/** Asks a person to price a part. Asking again while one is waiting returns that request. */
export async function requestCustomQuote(
  input: QuoteRequestInput,
): Promise<{ requestId: string } | { error: string }> {
  const missing = { error: "We can't find this part. Upload it again to ask for a quote." };
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { error: "Check your name, email and quantity, then send it again." };
  const { partId, configuration, quantity, ...contact } = parsed.data;
  const user = await getCurrentUser();
  if (!user) return missing;
  const ownerId = user.id;
  const reasons = await whyNoPrice({ partId, ownerId, configuration, quantity });

  const result = await db().transaction(async (tx) => {
    // Locked, so pressing Send twice can't make two requests.
    const [part] = await tx
      .select({ id: parts.id })
      .from(parts)
      .where(and(ownedPart(partId, ownerId), ne(parts.status, "uploading")))
      .for("update");
    if (!part) return missing;
    const open = await openQuoteRequest(partId, tx);
    if (open) return { requestId: open.id, isNew: false };
    const [request] = await tx
      .insert(customQuoteRequests)
      .values({ ownerId, partId, configuration, quantity, ...contact, reasons })
      .returning({ id: customQuoteRequests.id });
    return { requestId: request.id, isNew: true };
  });
  if ("error" in result) return result;
  if (result.isNew) await announceRequest(result.requestId);
  revalidatePath(`/parts/${partId}`); // Going back shows that it's been sent.
  return { requestId: result.requestId };
}

/** What the customer was told. Empty when they could have bought it but asked anyway. */
async function whyNoPrice(input: {
  partId: string;
  ownerId: string;
  configuration: PartConfiguration | null;
  quantity: number;
}) {
  const { configuration, ...rest } = input;
  const part = await getPart(input);
  if (part?.status === "failed") return [part.error.message];
  const options = await getPartOptions(input);
  if (options && options.blocked.length > 0) return options.blocked.map((issue) => issue.message);
  const price = configuration && (await priceConfiguration({ ...rest, configuration }));
  return price?.status === "unavailable" ? price.issues.map((issue) => issue.message) : [];
}
