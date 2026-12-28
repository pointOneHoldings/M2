/**
 * Emails about orders. Each is saved together with the change it announces, so an order can't
 * change without its emails or the other way round. Sending comes after, and can be repeated:
 * the email service drops a second copy with the same key.
 */
import "server-only";
import { setTimeout } from "node:timers/promises";
import { and, asc, eq, gt, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db, orderEmails, type Queryable } from "@/db";
import { sendEmail, type Email } from "@/server/email";

type EmailKind = (typeof orderEmails.$inferSelect)["kind"];

export const queueEmail = async (
  tx: Queryable,
  orderId: string,
  kind: EmailKind,
  { to, subject, text }: Email,
) => {
  await tx.insert(orderEmails).values({ orderId, kind, to, subject, text });
};

/** Longer than one try takes, so nobody else picks up an email that's being sent. */
const CLAIM_MS = 60_000;
/** Resend refuses more than a few a second, so a longer queue goes in batches with a pause. */
const BATCH = 3;
const PAUSE_MS = 500;
/** Someone may be waiting for the page. The next call sends the rest. */
const ENOUGH_MS = 10_000;

/**
 * Sends what's waiting, for any order, and never throws. Call it after a change. What fails is
 * tried again by a later call, for a day. After that an admin has to ask for it.
 */
export async function deliverEmails() {
  const start = Date.now();
  try {
    while (Date.now() < start + ENOUGH_MS) {
      const emails = await claim(new Date(start - CLAIM_MS));
      await Promise.all(emails.map(send));
      if (emails.length < BATCH) return;
      await setTimeout(PAUSE_MS);
    }
  } catch (error) {
    console.error("Could not send the waiting order emails", error);
  }
}

async function send({ id, to, subject, text }: typeof orderEmails.$inferSelect) {
  const result = await sendEmail({ key: id, to, subject, text }).then(
    () => ({ sentAt: new Date(), error: null }),
    (error: unknown) => {
      console.error(`Could not send order email ${id}`, error);
      return { error: String(error).slice(0, 500) };
    },
  );
  await db().update(orderEmails).set(result).where(eq(orderEmails.id, id));
}

/** New ones first, so that old ones that keep failing hold nothing up. */
const claim = (triedBefore: Date) =>
  db().transaction(async (tx) => {
    const now = new Date();
    const due = await tx
      .select()
      .from(orderEmails)
      .where(
        and(
          isNull(orderEmails.sentAt),
          gt(orderEmails.retryUntil, now),
          or(isNull(orderEmails.triedAt), lt(orderEmails.triedAt, triedBefore)),
        ),
      )
      .orderBy(sql`${orderEmails.triedAt} nulls first`, asc(orderEmails.createdAt))
      .limit(BATCH)
      .for("update", { skipLocked: true });
    if (due.length > 0)
      await tx
        .update(orderEmails)
        .set({ triedAt: now })
        .where(
          inArray(
            orderEmails.id,
            due.map(({ id }) => id),
          ),
        );
    return due;
  });

/** Makes an order's unsent emails due now. Returns how many there are. */
export async function retryEmails(tx: Queryable, orderId: string, which?: SQL) {
  const waiting = await tx
    .update(orderEmails)
    .set({
      // Long ago, not null: `stopJob` has to know that it was tried.
      triedAt: sql`case when ${orderEmails.triedAt} is not null then 'epoch'::timestamptz end`,
      retryUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
    })
    .where(and(eq(orderEmails.orderId, orderId), isNull(orderEmails.sentAt), which))
    .returning({ id: orderEmails.id });
  return waiting.length;
}

/** For emails that a later change made wrong. Returns them. */
export const dropUnsent = (tx: Queryable, orderId: string, ...kinds: EmailKind[]) =>
  tx
    .delete(orderEmails)
    .where(
      and(
        eq(orderEmails.orderId, orderId),
        inArray(orderEmails.kind, kinds),
        isNull(orderEmails.sentAt),
      ),
    )
    .returning();
