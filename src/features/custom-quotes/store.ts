/** Custom quotes: a person prices what the store couldn't. Callers check who is asking. */
import "server-only";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { customQuoteRequests, db, files, parts, quotes, user, type Queryable } from "@/db";
import { describeConfiguration } from "@/features/pricing";
import type { Answer } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

export const REQUEST_TABS = {
  open: { label: "To answer", statuses: ["new", "in_review"] },
  answered: { label: "Answered", statuses: ["answered"] },
  declined: { label: "Declined", statuses: ["declined"] },
} as const;
export type RequestTab = keyof typeof REQUEST_TABS;

export const STATUS_LABELS = {
  new: "New",
  in_review: "In review",
  answered: "Answered",
  declined: "Declined",
} as const;

export const listRequests = (tab: RequestTab) =>
  db()
    .select({
      id: customQuoteRequests.id,
      status: customQuoteRequests.status,
      partName: parts.name,
      contactName: customQuoteRequests.contactName,
      quantity: customQuoteRequests.quantity,
      createdAt: customQuoteRequests.createdAt,
    })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
    .where(inArray(customQuoteRequests.status, REQUEST_TABS[tab].statuses))
    // The longest wait first, but the latest answers first.
    .orderBy(
      tab === "open" ? asc(customQuoteRequests.createdAt) : desc(customQuoteRequests.updatedAt),
    )
    .limit(200);

export async function countOpenRequests() {
  const [row] = await db()
    .select({ value: count() })
    .from(customQuoteRequests)
    .where(inArray(customQuoteRequests.status, REQUEST_TABS.open.statuses));
  return row.value;
}

/** Everything an admin needs to answer one request. */
export async function getRequest(id: string) {
  const [row] = await db()
    .select({ request: customQuoteRequests, part: parts, quote: quotes })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
    .leftJoin(quotes, eq(quotes.id, customQuoteRequests.quoteId))
    .where(eq(customQuoteRequests.id, id));
  if (!row) return null;
  const { request, part } = row;
  const fileIds = [part.sourceFileId, part.svgFileId].filter((fileId) => fileId !== null);
  const [partFiles, chosen] = await Promise.all([
    db().select().from(files).where(inArray(files.id, fileIds)),
    request.configuration ? describeConfiguration(request.configuration) : null,
  ]);
  return {
    ...row,
    chosen,
    sourceFile: partFiles.find((file) => file.id === part.sourceFileId) ?? null,
    drawing: partFiles.find((file) => file.id === part.svgFileId && file.uploadedAt) ?? null,
  };
}

/**
 * Changes when the request is answered or the part is measured again, so an answer written before
 * that is refused. A private note doesn't change it.
 */
export const versionOf = (
  request: Pick<typeof customQuoteRequests.$inferSelect, "status" | "quoteId">,
  part: Pick<typeof parts.$inferSelect, "analyzedAt">,
) => `${request.status === "declined"} ${request.quoteId} ${part.analyzedAt?.toISOString()}`;

/** `seen` is the version that this change made. */
type Sent = { email: string; partName: string; seen: string };
type Outcome = { sent: Sent } | { error: string };

/** Locks a request and its part, and hands them over if nobody has changed either. */
async function changeRequest(
  requestId: string,
  seen: string,
  change: (
    tx: Queryable,
    request: typeof customQuoteRequests.$inferSelect,
    part: typeof parts.$inferSelect,
  ) => Promise<{ error: string } | void>,
): Promise<Outcome> {
  return db().transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(customQuoteRequests)
      .where(eq(customQuoteRequests.id, requestId))
      .for("update");
    if (!request) return { error: "This request no longer exists" };
    // The lock stops the part being measured again, at another size, until the price is saved.
    const [part] = await tx.select().from(parts).where(eq(parts.id, request.partId)).for("share");
    if (versionOf(request, part) !== seen)
      return { error: "Something changed since you opened this page. Reload it and look again." };
    const problem = await change(tx, request, part);
    if (problem) return problem;
    const [changed] = await tx
      .select()
      .from(customQuoteRequests)
      .where(eq(customQuoteRequests.id, requestId));
    return {
      sent: { email: request.contactEmail, partName: part.name, seen: versionOf(changed, part) },
    };
  });
}

/** Saves the price and links it to the request. Answering again replaces the price on offer. */
export const answerRequest = (requestId: string, answer: Answer): Promise<Outcome> =>
  changeRequest(requestId, answer.seen, async (tx, request, part) => {
    // A file nobody could read can still be quoted. It just has no measurements to keep.
    if (part.status !== "ready" && part.status !== "failed")
      return { error: "This part is being measured. Try in a minute." };
    const [quote] = await tx
      .insert(quotes)
      .values({
        partId: part.id,
        source: "custom",
        configuration: { process: "custom", description: answer.description },
        analysis: part.status === "ready" ? part.analysis : null,
        quantity: answer.quantity,
        unitPriceCents: answer.unitPriceCents,
        totalCents: answer.unitPriceCents * answer.quantity,
        shippingCents: answer.shippingCents,
        unitWeightLb: answer.unitWeightLb,
        unitSizeIn: answer.unitSizeIn,
        productionDays: answer.productionDays,
        expiresAt: new Date(Date.now() + answer.validDays * DAY_MS),
      })
      .returning({ id: quotes.id });
    await tx
      .update(customQuoteRequests)
      .set({ status: "answered", quoteId: quote.id, reply: answer.reply })
      .where(eq(customQuoteRequests.id, request.id));
  });

/** A request that already has a price can't be declined: the customer may be buying it. */
export const declineRequest = (
  requestId: string,
  { reply, seen }: { reply: string; seen: string },
): Promise<Outcome> =>
  changeRequest(requestId, seen, async (tx, request) => {
    if (request.status === "answered" || request.status === "declined")
      return { error: "This request has already been answered" };
    await tx
      .update(customQuoteRequests)
      .set({ status: "declined", reply })
      .where(eq(customQuoteRequests.id, request.id));
  });

/** Writing a note on a new request also marks it as being worked on. */
export async function saveNote(requestId: string, adminNote: string) {
  await db().transaction(async (tx) => {
    const byId = eq(customQuoteRequests.id, requestId);
    await tx.update(customQuoteRequests).set({ adminNote }).where(byId);
    await tx
      .update(customQuoteRequests)
      .set({ status: "in_review" })
      .where(and(byId, eq(customQuoteRequests.status, "new")));
  });
}

/** What the customer may see of their own request. Never the admin's note. */
export async function getMyRequest(id: string, ownerId: string) {
  const [row] = await db()
    .select({
      status: customQuoteRequests.status,
      partId: customQuoteRequests.partId,
      partName: parts.name,
      quantity: customQuoteRequests.quantity,
      contactEmail: customQuoteRequests.contactEmail,
      reasons: customQuoteRequests.reasons,
      reply: customQuoteRequests.reply,
      createdAt: customQuoteRequests.createdAt,
      quote: {
        id: quotes.id,
        configuration: quotes.configuration,
        quantity: quotes.quantity,
        unitPriceCents: quotes.unitPriceCents,
        totalCents: quotes.totalCents,
        shippingCents: quotes.shippingCents,
        productionDays: quotes.productionDays,
        expiresAt: quotes.expiresAt,
      },
    })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
    .leftJoin(quotes, eq(quotes.id, customQuoteRequests.quoteId))
    .where(and(eq(customQuoteRequests.id, id), eq(customQuoteRequests.ownerId, ownerId)));
  if (!row) return null;
  // A declined request keeps no price on offer.
  const quote = row.status === "answered" ? row.quote : null;
  return {
    ...row,
    quote: quote && {
      ...quote,
      expired: quote.expiresAt <= new Date(),
      included: (await describeConfiguration(quote.configuration)).material,
    },
  };
}

/** Who to tell about a new request, and what about. Undefined when it's gone. */
export async function getAnnouncement(requestId: string) {
  const [[request], admins] = await Promise.all([
    db()
      .select({
        partName: parts.name,
        quantity: customQuoteRequests.quantity,
        contactName: customQuoteRequests.contactName,
      })
      .from(customQuoteRequests)
      .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
      .where(eq(customQuoteRequests.id, requestId)),
    db().select({ email: user.email }).from(user).where(eq(user.role, "admin")),
  ]);
  return request && { ...request, emails: admins.map(({ email }) => email) };
}
