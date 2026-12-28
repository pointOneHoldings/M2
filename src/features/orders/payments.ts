/** Taking and returning money, and what happens after each. */
import "server-only";
import { and, eq } from "drizzle-orm";
import type Stripe from "stripe";
import { z } from "zod";
import { db, orders } from "@/db";
import { env } from "@/server/env";
import {
  askForHelp,
  confirmOrder,
  confirmRefund,
  emailCustomer,
  reportFailedRefund,
} from "./emails";
import { cancelJob, sendJob } from "./jobs";
import {
  addPartialRefund,
  approveOrder,
  cancelUnpaid,
  completePayment,
  lockOrder,
  markRefunded,
} from "./lifecycle";
import { tryAll } from "./notices";
import { itemsOf, type PlacedOrder } from "./place-order";
import {
  createCheckoutSession,
  orderIdOf,
  paymentIn,
  stripe,
  stripeErrorCode,
  type Payment,
} from "./stripe";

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

/** Tells the customer, the shop and, when it's stuck, the admins. Throws if any wasn't told. */
const announce = (orderId: string) =>
  tryAll(orderId, [
    ["The order confirmation couldn't be emailed to the customer.", () => confirmOrder(orderId)],
    [
      "The job couldn't be emailed to the shop.",
      async () => {
        // Does nothing for an order that's held for review.
        const result = await sendJob(orderId);
        if (result === "failed") throw new Error("The job wasn't sent");
        return result === "sent";
      },
    ],
    ["The admins couldn't be emailed about this order.", () => askForHelp(orderId)],
  ]);

/** For the customer's own request: they've paid, so a lost email isn't their problem. */
export async function recordPayment(payment: Payment) {
  await db().transaction((tx) => completePayment(tx, payment));
  await announce(payment.orderId).catch(() => {}); // Noted on the order, and Stripe's call retries.
}

/**
 * Asks Stripe whether an order was paid, in case its webhook is late or lost.
 * Returns the session, or null when there is none.
 */
export async function checkPayment(order: Pick<PlacedOrder, "stripeCheckoutSessionId">) {
  const api = stripe();
  if (!api || !order.stripeCheckoutSessionId) return null;
  let session: Stripe.Checkout.Session;
  try {
    session = await api.checkout.sessions.retrieve(order.stripeCheckoutSessionId);
  } catch (error) {
    // Made with other keys, such as test ones, so nobody can pay it here.
    if (stripeErrorCode(error) === "resource_missing") return null;
    throw error;
  }
  const payment = paymentIn(session);
  if (payment) await recordPayment(payment);
  return session;
}

/** Closes an order's payment page. True when it turns out to be paid. */
async function closePaymentPage(order: PlacedOrder): Promise<boolean> {
  const session = await checkPayment(order);
  if (session?.status !== "open") return session?.payment_status === "paid";
  try {
    await stripe()!.checkout.sessions.expire(session.id);
    return false;
  } catch (error) {
    // The customer may have paid, or the page run out, since we looked.
    const now = await checkPayment(order);
    if (now?.status === "open") throw error;
    return now?.payment_status === "paid";
  }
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
    if (await closePaymentPage(order)) return order.id;
    await db().transaction(async (tx) => {
      const now = await lockOrder(tx, order.id, ["pending_payment"]);
      // Another tab opened a payment page since, which we haven't closed.
      if (now && now.stripeCheckoutSessionId !== order.stripeCheckoutSessionId)
        throw new Error(`Order ${order.id} is being checked out in another tab`);
      await cancelUnpaid(tx, order.id);
    });
  }
  return null;
}

/**
 * Call with an event whose signature was checked. Stripe sends some events twice, so each case
 * changes nothing the second time. When this throws, Stripe sends the event again later.
 */
export async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const payment = paymentIn(event.data.object);
      if (!payment) return;
      await db().transaction((tx) => completePayment(tx, payment));
      return announce(payment.orderId);
    }
    case "checkout.session.expired": {
      const orderId = orderIdOf(event.data.object);
      if (orderId) await db().transaction((tx) => cancelUnpaid(tx, orderId));
      return;
    }
    case "charge.refunded":
      return recordRefund(event.data.object);
    case "refund.failed": {
      const { id, amount, payment_intent: intent } = event.data.object;
      if (typeof intent !== "string") return;
      const [order] = await db()
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.stripePaymentIntentId, intent));
      if (order) await reportFailedRefund(order.id, id, amount);
    }
  }
}

async function recordRefund(charge: Stripe.Charge) {
  const orderId = z.uuid().safeParse(charge.metadata.order_id).data;
  if (!orderId) return; // The Stripe account may be used for other things.
  const [order] = await db()
    .select({ paidAt: orders.paidAt })
    .from(orders)
    .where(eq(orders.id, orderId));
  if (order && !order.paidAt) throw new Error(`Order ${orderId} was refunded before it was paid`);
  if (!order) return;
  if (!charge.refunded)
    return db().transaction((tx) => addPartialRefund(tx, orderId, charge.amount_refunded));
  await db().transaction((tx) => markRefunded(tx, orderId));
  await afterRefund(orderId);
}

const afterRefund = (orderId: string) =>
  tryAll(orderId, [
    ["The shop couldn't be emailed to stop. Please call them.", () => cancelJob(orderId)],
    ["The refund email to the customer couldn't be sent.", () => confirmRefund(orderId)],
  ]);

/** Cancels a paid order that hasn't shipped and returns all the money. */
export async function refundOrder(orderId: string, actorId: string): Promise<boolean> {
  const order = await db().transaction((tx) =>
    lockOrder(tx, orderId, ["in_review", "paid", "in_production"]),
  );
  if (!order) return false;
  const api = stripe();
  if (api) {
    if (!order.stripePaymentIntentId) throw new Error(`Order ${orderId} has no Stripe payment`);
    try {
      // Returns whatever hasn't been refunded yet, so asking twice can't return too much.
      await api.refunds.create({ payment_intent: order.stripePaymentIntentId });
    } catch (error) {
      if (stripeErrorCode(error) !== "charge_already_refunded") throw error;
    }
  }
  await db().transaction((tx) => markRefunded(tx, orderId, actorId));
  // The money is on its way, so a lost email is only a note. Stripe's own event tries it again.
  await afterRefund(orderId).catch(() => {});
  return true;
}

/** Releases an order that was held for review. */
export async function approve(orderId: string, actorId: string): Promise<boolean> {
  if (!(await approveOrder(orderId, actorId))) return false;
  await emailCustomer(orderId, "approved");
  await sendJob(orderId, { actorId });
  return true;
}
