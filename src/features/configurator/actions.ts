"use server";

import { and, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { partConfigurationSchema, quantitySchema } from "@/contracts/configuration";
import { customQuoteRequests, db, parts } from "@/db";
import { blockingWarnings } from "@/features/parts/part";
import { ownedPart } from "@/features/parts/queries";
import { priceConfiguration } from "@/features/pricing";
import { getCurrentUser } from "@/server/session";

const requestSchema = z.object({
  partId: z.uuid(),
  configuration: partConfigurationSchema.nullable(),
  quantity: quantitySchema,
  contactName: z.string().trim().min(1).max(100),
  contactEmail: z.email().max(200),
  message: z.string().trim().max(2000),
});

export type QuoteRequestInput = z.input<typeof requestSchema>;

/** Asks a person to price a part, then shows the request's page. Returns only on a problem. */
export async function requestCustomQuote(input: QuoteRequestInput): Promise<{ error: string }> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { error: "Check your name, email and quantity, then send it again." };
  const { partId, configuration, quantity, ...contact } = parsed.data;
  const user = await getCurrentUser();
  if (!user) return { error: "We can't find this part. Upload it again to ask for a quote." };
  const ownerId = user.id;

  const price =
    configuration && (await priceConfiguration({ partId, ownerId, configuration, quantity }));
  const issues = price?.status === "unavailable" ? price.issues : [];

  const requestId = await db().transaction(async (tx) => {
    // Locked, so pressing Send twice can't make two requests.
    const [part] = await tx
      .select()
      .from(parts)
      .where(and(ownedPart(partId, ownerId), eq(parts.status, "ready")))
      .for("update");
    if (!part?.analysis) return null;
    const [open] = await tx
      .select({ id: customQuoteRequests.id })
      .from(customQuoteRequests)
      .where(
        and(
          eq(customQuoteRequests.partId, partId),
          eq(customQuoteRequests.ownerId, ownerId),
          inArray(customQuoteRequests.status, ["new", "in_review"]),
        ),
      )
      .limit(1);
    if (open) return open.id;

    const reasons = [...blockingWarnings(part.analysis), ...issues].map(({ message }) => message);
    const [request] = await tx
      .insert(customQuoteRequests)
      .values({
        ownerId,
        partId,
        configuration,
        quantity,
        ...contact,
        reasons: [...new Set(reasons)],
      })
      .returning({ id: customQuoteRequests.id });
    return request.id;
  });
  if (!requestId) return { error: "We can't find this part. Upload it again to ask for a quote." };
  redirect(`/quotes/${requestId}`);
}
