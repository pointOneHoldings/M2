import "server-only";
import { and, desc, eq } from "drizzle-orm";
import type { PartConfiguration } from "@/contracts/configuration";
import { customQuoteRequests, db, parts } from "@/db";
import { ownedPart } from "@/features/parts/queries";

/** Remembers the latest choices. False if the part isn't there or isn't ready. */
export async function saveConfiguration(
  partId: string,
  ownerId: string,
  configuration: PartConfiguration,
) {
  // `updatedAt` belongs to the analysis while one is running, so leave those parts alone.
  const saved = await db()
    .update(parts)
    .set({ configuration })
    .where(and(ownedPart(partId, ownerId), eq(parts.status, "ready")))
    .returning({ id: parts.id });
  return saved.length > 0;
}

/** The newest custom quote request for a part, so the customer doesn't send it twice. */
export async function latestQuoteRequest(partId: string, ownerId: string) {
  const [request] = await db()
    .select({ id: customQuoteRequests.id, status: customQuoteRequests.status })
    .from(customQuoteRequests)
    .where(and(eq(customQuoteRequests.partId, partId), eq(customQuoteRequests.ownerId, ownerId)))
    .orderBy(desc(customQuoteRequests.createdAt))
    .limit(1);
  return request ?? null;
}
