/**
 * Emails about orders. Each is saved together with the change it announces, so an order can't
 * change without its emails or the other way round. Sending comes after, and can be repeated:
 * the email service drops a second copy with the same key.
 */
import "server-only";
import { and, asc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { db, orderEmails, type Queryable } from "@/db";
import { sendEmail, type Email } from "@/server/email";

export const queueEmail = async (
  tx: Queryable,
  orderId: string,
  kind: (typeof orderEmails.$inferSelect)["kind"],
  { to, subject, text }: Email,
) => {
  await tx.insert(orderEmails).values({ orderId, kind, to, subject, text });
};

/** Longer than one try takes, so nobody else picks up an email that's being sent. */
const CLAIM_MS = 60_000;

/**
 * Sends what's waiting, for any order, and never throws. Call it after a change. What fails is
 * tried again by the next call, for a day. After that an admin has to ask for it.
 */
export async function deliverEmails() {
  try {
    const emails = await claim();
    await Promise.all(
      emails.map(async ({ id, to, subject, text }) => {
        const result = await sendEmail({ key: id, to, subject, text }).then(
          () => ({ sentAt: new Date(), error: null }),
          (error: unknown) => {
            console.error(`Could not send order email ${id}`, error);
            return { error: String(error).slice(0, 500) };
          },
        );
        await db().update(orderEmails).set(result).where(eq(orderEmails.id, id));
      }),
    );
  } catch (error) {
    console.error("Could not send the waiting order emails", error);
  }
}

const claim = () =>
  db().transaction(async (tx) => {
    const now = new Date();
    const due = await tx
      .select()
      .from(orderEmails)
      .where(
        and(
          isNull(orderEmails.sentAt),
          gt(orderEmails.retryUntil, now),
          or(
            isNull(orderEmails.triedAt),
            lt(orderEmails.triedAt, new Date(now.getTime() - CLAIM_MS)),
          ),
        ),
      )
      .orderBy(asc(orderEmails.createdAt))
      .limit(20)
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

/** For an admin who fixed the cause. */
export const retryEmails = (orderId: string) =>
  db()
    .update(orderEmails)
    .set({ triedAt: null, retryUntil: new Date(Date.now() + 24 * 60 * 60 * 1000) })
    .where(and(eq(orderEmails.orderId, orderId), isNull(orderEmails.sentAt)));
