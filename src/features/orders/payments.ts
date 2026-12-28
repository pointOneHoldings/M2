/** Taking and returning money, and what happens after each. */
import "server-only";
import { and, eq } from "drizzle-orm";
import type Stripe from "stripe";
import { db, orders, stripeEvents } from "@/db";
import { env } from "@/server/env";
import { emailCustomer } from "./emails";
import { cancelJob, sendJob } from "./jobs";
import { approveOrder, cancelUnpaid, completePayment, lockOrder, markRefunded } from "./lifecycle";
import { itemsOf, type PlacedOrder } from "./place-order";
import type { OrderStatus } from "./status";
import { createCheckoutSession, orderIdOf, paymentIn, stripe, type Payment } from "./stripe";

/** Where to send the customer to pay. */
export async function startPayment(order: PlacedOrder): Promise<string> {
  const api = stripe();
  if (!api) return `${env().APP_URL}/checkout/pay/${order.id}`;
  const session = await createCheckoutSession(api, order, await itemsOf(order.id));
  const [saved] = await db()
    .update(orders)
    .set({ stripeCheckoutSessionId: session.id })
    .where(and(eq(orders.id, order.id), eq(orders.status, "pending_payment")))
    .returning({ id: orders.id });
  if (!saved || !session.url) {
    await api.checkout.sessions.expire(session.id);
    throw new Error(`Order ${order.id} was cancelled while its payment page was being made`);
  }
  return session.url;
}

async function afterPayment(orderId: string) {
  await emailCustomer(orderId, "placed");
  await sendJob(orderId); // Does nothing for an order that's held for review.
}

export async function recordPayment(payment: Payment) {
  if (await db().transaction((tx) => completePayment(tx, payment)))
    await afterPayment(payment.orderId);
}

/**
 * Asks Stripe whether an order was paid, in case its webhook is late or lost.
 * Returns the session, or null when there is none.
 */
export async function checkPayment(order: Pick<PlacedOrder, "stripeCheckoutSessionId">) {
  const api = stripe();
  if (!api || !order.stripeCheckoutSessionId) return null;
  const session = await api.checkout.sessions.retrieve(order.stripeCheckoutSessionId);
  const payment = paymentIn(session);
  if (payment) await recordPayment(payment);
  return session;
}

/**
 * Closes the customer's unfinished checkouts, so an old tab can't pay for the same cart twice.
 * Returns the id of an order that turns out to be paid already.
 */
export async function closeUnpaidOrders(ownerId: string): Promise<string | null> {
  const unpaid = await db()
    .select()
    .from(orders)
    .where(and(eq(orders.ownerId, ownerId), eq(orders.status, "pending_payment")));
  for (const order of unpaid) {
    const session = await checkPayment(order);
    if (session?.payment_status === "paid") return order.id;
    if (session?.status === "open") await stripe()!.checkout.sessions.expire(session.id);
    await db().transaction((tx) => cancelUnpaid(tx, order.id));
  }
  return null;
}

/** Call with an event whose signature was checked. */
export async function handleStripeEvent(event: Stripe.Event) {
  const after = await db().transaction(async (tx): Promise<(() => Promise<void>) | null> => {
    const [first] = await tx
      .insert(stripeEvents)
      .values({ id: event.id, type: event.type })
      .onConflictDoNothing()
      .returning();
    if (!first) return null;
    switch (event.type) {
      case "checkout.session.completed": {
        const payment = paymentIn(event.data.object);
        if (!payment || !(await completePayment(tx, payment))) return null;
        return () => afterPayment(payment.orderId);
      }
      case "checkout.session.expired": {
        const orderId = orderIdOf(event.data.object);
        if (orderId) await cancelUnpaid(tx, orderId);
        return null;
      }
      case "charge.refunded": {
        const { payment_intent: intent, refunded } = event.data.object;
        // Partial refunds, such as for one bad part, leave the order as it is.
        if (!refunded || typeof intent !== "string") return null;
        const [order] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(eq(orders.stripePaymentIntentId, intent));
        const before = order && (await markRefunded(tx, order.id));
        return before ? () => afterRefund(order.id, before) : null;
      }
      default:
        return null;
    }
  });
  await after?.();
}

async function afterRefund(orderId: string, before: OrderStatus) {
  if (before === "in_production") await cancelJob(orderId);
  await emailCustomer(orderId, "refunded");
}

/** Cancels a paid order that hasn't shipped and returns all the money. */
export async function refundOrder(orderId: string, actorId: string): Promise<boolean> {
  const order = await db().transaction((tx) =>
    lockOrder(tx, orderId, ["in_review", "paid", "in_production"]),
  );
  if (!order) return false;
  const api = stripe();
  if (api) {
    if (!order.stripePaymentIntentId) throw new Error(`Order ${orderId} has no Stripe payment`);
    await api.refunds.create(
      { payment_intent: order.stripePaymentIntentId },
      { idempotencyKey: `refund-${orderId}` },
    );
  }
  const before = await db().transaction((tx) => markRefunded(tx, orderId, actorId));
  if (before) await afterRefund(orderId, before);
  return true;
}

/** Releases an order that was held for review. */
export async function approve(orderId: string, actorId: string): Promise<boolean> {
  if (!(await approveOrder(orderId, actorId))) return false;
  await emailCustomer(orderId, "approved");
  await sendJob(orderId, { actorId });
  return true;
}
