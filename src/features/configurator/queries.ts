import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { customQuoteRequests, db } from "@/db";

export type QuoteRequestSummary = { id: string; status: "waiting" | "answered" };

/** The latest custom quote request for a part, unless we declined it. */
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
