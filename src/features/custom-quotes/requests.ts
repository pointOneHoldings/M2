/** A customer's requests for a price. Callers check who is asking. */
import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { customQuoteRequests, db, type Queryable } from "@/db";

/** The request a person still has to answer for this part, if there is one. */
export async function openQuoteRequest(partId: string, tx: Queryable) {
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

export type QuoteRequestSummary = { id: string; status: "waiting" | "answered" };

/** The latest request for a part, unless we declined it. */
export async function latestQuoteRequest(
  partId: string,
  ownerId: string,
): Promise<QuoteRequestSummary | null> {
  const [request] = await db()
    .select({ id: customQuoteRequests.id, status: customQuoteRequests.status })
    .from(customQuoteRequests)
    .where(and(eq(customQuoteRequests.partId, partId), eq(customQuoteRequests.ownerId, ownerId)))
    .orderBy(desc(customQuoteRequests.createdAt))
    .limit(1);
  if (!request || request.status === "declined") return null;
  return { id: request.id, status: request.status === "answered" ? "answered" : "waiting" };
}
