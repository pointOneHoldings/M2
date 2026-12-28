/** Taking and returning money, and what happens after each. */
import "server-only";
import { and, eq } from "drizzle-orm";
import type Stripe from "stripe";
import { z } from "zod";
import { db, orders } from "@/db";
import { env } from "@/server/env";
import { askForHelp, confirmOrder, emailCustomer } from "./emails";
import { cancelJob, sendJob } from "./jobs";
import {
  addPartialRefund,
  approveOrder,
  cancelUnpaid,
  completePayment,
  lockOrder,
  markRefunded,
} from "./lifecycle";
import { itemsOf, type PlacedOrder } from "./place-order";
import type { OrderStatus } from "./status";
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

/**
 * Records a payment, then tells the customer and the shop. Every step checks whether it was
 * already done, so when something fails halfway, Stripe's next try picks up from there.
 */
export async function recordPayment(payment: Payment) {
  const { orderId } = payment;
  await db().transaction((tx) => completePayment(tx, payment));
  const firstTime = await confirmOrder(orderId);
  const job = await sendJob(orderId); // Does nothing for an order that's held for review.
  if (firstTime && job !== "sent") await askForHelp(orderId);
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
    await db().transaction((tx) => cancelUnpaid(tx, order.id));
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
      if (payment) await recordPayment(payment);
      return;
    }
    case "checkout.session.expired": {
      const orderId = orderIdOf(event.data.object);
      if (orderId) await db().transaction((tx) => cancelUnpaid(tx, orderId));
      return;
    }
    case "charge.refunded":
      return recordRefund(event.data.object);
  }
}

async function recordRefund(charge: Stripe.Charge) {
  const orderId = z.uuid().safeParse(charge.metadata.order_id).data;
  if (!orderId) return; // The Stripe account may be used for other things.
  if (charge.refunded) {
    const before = await db().transaction((tx) => markRefunded(tx, orderId));
    if (before) return afterRefund(orderId, before);
  }
  const [order] = await db()
    .select({ paidAt: orders.paidAt })
    .from(orders)
    .where(eq(orders.id, orderId));
  if (order && !order.paidAt) throw new Error(`Order ${orderId} was refunded before it was paid`);
  if (order && !charge.refunded)
    await db().transaction((tx) => addPartialRefund(tx, orderId, charge.amount_refunded));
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
    try {
      // Returns whatever hasn't been refunded yet, so asking twice can't return too much.
      await api.refunds.create({ payment_intent: order.stripePaymentIntentId });
    } catch (error) {
      if (stripeErrorCode(error) !== "charge_already_refunded") throw error;
    }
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
