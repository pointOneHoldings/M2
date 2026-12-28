/** Emails that must go out once, however often Stripe or a person repeats the step before them. */
import "server-only";
import { and, eq } from "drizzle-orm";
import { db, orderEvents, orderNotices, type Queryable } from "@/db";
import { addNote, lockOrder } from "./lifecycle";
import type { PlacedOrder } from "./place-order";
import type { OrderStatus } from "./status";

/**
 * Runs `send` if the order is in one of these statuses and hasn't had this notice. The order
 * stays locked meanwhile, so two requests can't both send it. A failure undoes the record.
 * False when the order is in another status, so nothing was sent.
 */
export const sendOnce = (
  orderId: string,
  kind: string,
  from: OrderStatus[],
  /** `key` stops the email service from sending it twice too. */
  send: (order: PlacedOrder, tx: Queryable, key: string) => Promise<void>,
) =>
  db().transaction(async (tx) => {
    const order = await lockOrder(tx, orderId, from);
    if (!order) return false;
    const [first] = await tx
      .insert(orderNotices)
      .values({ orderId, kind })
      .onConflictDoNothing()
      .returning();
    if (first) await send(order, tx, `${orderId}/${kind}`);
    return true;
  });

/**
 * Tries every step, so one lost email doesn't hold up the others. Then throws if any failed,
 * which makes Stripe call again. Each problem is a note for us until a later try succeeds.
 * A step answers false when it had nothing to do, which leaves the note there.
 */
export async function tryAll(orderId: string, steps: [problem: string, () => Promise<unknown>][]) {
  let failure: unknown;
  for (const [problem, step] of steps) {
    const same = and(eq(orderEvents.orderId, orderId), eq(orderEvents.message, problem));
    try {
      const done = await step();
      if (done !== false) await db().delete(orderEvents).where(same);
    } catch (error) {
      failure = error;
      console.error(`Order ${orderId}: ${problem}`, error);
      if ((await db().select().from(orderEvents).where(same)).length === 0)
        await addNote(db(), orderId, problem);
    }
  }
  if (failure) throw failure;
}
