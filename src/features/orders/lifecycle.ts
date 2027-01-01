/**
 * How an order moves from one status to the next.
 *
 * pending_payment → paid → in_production → shipped → delivered
 *
 * Large orders stop at in_review between payment and production. An unpaid order can be
 * cancelled, and a paid one refunded. Each step locks the order and checks where it is, so doing
 * something twice changes nothing. The emails each step causes are saved with it.
 */
import "server-only";
import { and, eq, inArray, max, not } from "drizzle-orm";
import {
  cartItems,
  carts,
  db,
  orderEvents,
  orderItems,
  orders,
  quotes,
  shipments,
  type Queryable,
} from "@/db";
import { isOffered } from "@/features/cart";
import { getActiveRateCard } from "@/features/pricing";
import { formatCents } from "@/lib/format";
import { addBusinessDays } from "@/lib/business-days";
import { emailAdmins, emailCustomer } from "./emails";
import { queueJob, stopJob } from "./jobs";
import { dropUnsent } from "./outbox";
import type { OrderStatus } from "./status";
import type { Payment } from "./stripe";

type Order = typeof orders.$inferSelect;

/** Everything after the money arrived. */
const PAID: OrderStatus[] = [
  "in_review",
  "paid",
  "in_production",
  "shipped",
  "delivered",
  "refunded",
];

/** Waits for anyone else changing this order. Null unless it's in one of these statuses. */
export async function lockOrder(tx: Queryable, orderId: string, from: OrderStatus[]) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
  return order && from.includes(order.status) ? order : null;
}

/** Changes the status and tells the customer why on their order page. */
export async function moveOrder(
  tx: Queryable,
  orderId: string,
  status: OrderStatus,
  message: string,
  { actorId, ...changes }: Partial<Order> & { actorId?: string } = {},
): Promise<Order> {
  const [order] = await tx
    .update(orders)
    .set({ ...changes, status })
    .where(eq(orders.id, orderId))
    .returning();
  await tx
    .insert(orderEvents)
    .values({ orderId, status, message, visibleToCustomer: true, actorId });
  return order;
}

/** For us only. */
export async function addNote(tx: Queryable, orderId: string, message: string, actorId?: string) {
  await tx.insert(orderEvents).values({ orderId, message, actorId });
}

async function shipDate(tx: Queryable, orderId: string) {
  const [{ days }] = await tx
    .select({ days: max(quotes.productionDays) })
    .from(orderItems)
    .innerJoin(quotes, eq(quotes.id, orderItems.quoteId))
    .where(eq(orderItems.orderId, orderId));
  return addBusinessDays(new Date(), days ?? 0);
}

/** Without an address for the shop, the order waits for an admin to pass the job sheet on. */
async function handToShop(tx: Queryable, order: Order, actorId?: string) {
  if (await queueJob(tx, order))
    await moveOrder(tx, order.id, "in_production", "We sent your order to production.", {
      actorId,
    });
  else
    await emailAdmins(
      tx,
      order,
      `Order ${order.number} has to go to the shop`,
      "It's paid for. Pass its job sheet on, then mark it as in production:",
    );
}

/** Changes nothing if the payment was already recorded. */
export async function completePayment(tx: Queryable, payment: Payment) {
  const { orderId, paymentIntentId, paidCents, taxCents } = payment;
  const order = await lockOrder(tx, orderId, ["pending_payment", "cancelled"]);
  if (!order) return;

  const totalCents = order.subtotalCents + order.shippingCents + taxCents;
  const notes: string[] = [];
  if (order.status === "cancelled") notes.push("Paid after its checkout was cancelled.");
  if (paidCents !== totalCents)
    notes.push(`Paid ${formatCents(paidCents)}, but the order is ${formatCents(totalCents)}.`);
  const replaced = await tx
    .select({ id: quotes.id })
    .from(orderItems)
    .innerJoin(quotes, eq(quotes.id, orderItems.quoteId))
    .where(and(eq(orderItems.orderId, orderId), not(isOffered())));
  if (replaced.length > 0) notes.push("We changed a custom price while the customer was paying.");
  const limit = (await getActiveRateCard(tx))?.reviewOrderCents;
  if (limit != null && order.subtotalCents >= limit)
    notes.push(`Parts come to ${formatCents(limit)} or more.`);

  const held = notes.length > 0;
  const placed = await moveOrder(
    tx,
    orderId,
    held ? "in_review" : "paid",
    held
      ? "We received your order. A person is checking it before production."
      : "We received your order and payment.",
    {
      paidAt: new Date(),
      stripePaymentIntentId: paymentIntentId,
      taxCents,
      totalCents,
      estimatedShipDate: await shipDate(tx, orderId),
    },
  );
  for (const note of notes) await addNote(tx, orderId, `Held for review: ${note}`);
  await emailCustomer(tx, placed, "placed");
  if (held) await emailAdmins(tx, placed, `Order ${order.number} needs checking`, notes.join("\n"));
  else await handToShop(tx, placed);

  // Take out only what was bought: the customer may have added more while paying.
  await tx.delete(cartItems).where(
    and(
      inArray(
        cartItems.quoteId,
        tx
          .select({ id: orderItems.quoteId })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId)),
      ),
      inArray(
        cartItems.cartId,
        tx
          .select({ id: carts.id })
          .from(carts)
          .where(and(eq(carts.ownerId, order.ownerId), eq(carts.status, "active"))),
      ),
    ),
  );
}

export async function cancelUnpaid(tx: Queryable, orderId: string) {
  if (!(await lockOrder(tx, orderId, ["pending_payment"]))) return;
  await moveOrder(
    tx,
    orderId,
    "cancelled",
    "This checkout wasn't finished, so nothing was charged.",
  );
}

export const approveOrder = (orderId: string, actorId: string) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["in_review"]))) return false;
    const approved = await moveOrder(
      tx,
      orderId,
      "paid",
      "We checked your order and it's ready for production.",
      { actorId, estimatedShipDate: await shipDate(tx, orderId) },
    );
    await emailCustomer(tx, approved, "approved");
    await handToShop(tx, approved, actorId);
    return true;
  });

export const startProduction = (orderId: string, actorId: string) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["paid"]))) return false;
    await moveOrder(tx, orderId, "in_production", "Your parts are in production.", { actorId });
    return true;
  });

/** Emails the job once more. Null when it worked. */
export const sendJobAgain = (orderId: string, actorId: string) =>
  db().transaction(async (tx) => {
    const order = await lockOrder(tx, orderId, ["paid", "in_production"]);
    if (!order) return "moved_on";
    if (!(await queueJob(tx, order))) return "no_address";
    if (order.status === "paid")
      await moveOrder(tx, orderId, "in_production", "We sent your order to production.", {
        actorId,
      });
    return null;
  });

/** Stops a leaked job link from sending the customer email after email. */
const MAX_SHIPMENTS = 20;

/** Can be repeated with another tracking number, for an order in several boxes. */
export const shipOrder = (
  orderId: string,
  { carrier, trackingNumber }: { carrier: string; trackingNumber: string },
  /** Left out when the shop enters it. */
  actorId?: string,
) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["in_production", "shipped"]))) return false;
    const boxes = await tx.select().from(shipments).where(eq(shipments.orderId, orderId));
    if (boxes.length >= MAX_SHIPMENTS) return false;
    if (boxes.some((box) => box.trackingNumber === trackingNumber)) return false;
    await tx.insert(shipments).values({ orderId, carrier, trackingNumber, shippedAt: new Date() });
    const shipped = await moveOrder(
      tx,
      orderId,
      "shipped",
      `Shipped with ${carrier}, tracking number ${trackingNumber}.`,
      { actorId },
    );
    await emailCustomer(tx, shipped, "shipped");
    return true;
  });

/** Takes back a wrong tracking number. Without any left, the order hasn't shipped after all. */
export const removeShipment = (orderId: string, shipmentId: string, actorId: string) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["shipped"]))) return false;
    const [removed] = await tx
      .delete(shipments)
      .where(and(eq(shipments.orderId, orderId), eq(shipments.id, shipmentId)))
      .returning();
    if (!removed) return false;
    const left = await tx.select().from(shipments).where(eq(shipments.orderId, orderId));
    const now = await moveOrder(
      tx,
      orderId,
      left.length > 0 ? "shipped" : "in_production",
      `Tracking number ${removed.trackingNumber} was a mistake.`,
      { actorId },
    );
    // The waiting email has the wrong number.
    if ((await dropUnsent(tx, orderId, "shipped")).length > 0 && left.length > 0)
      await emailCustomer(tx, now, "shipped");
    return true;
  });

export const markDelivered = (orderId: string, actorId: string) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["shipped"]))) return false;
    await tx
      .update(shipments)
      .set({ deliveredAt: new Date() })
      .where(eq(shipments.orderId, orderId));
    await moveOrder(tx, orderId, "delivered", "Your parts were delivered.", { actorId });
    return true;
  });

/** Records a refund that Stripe has made. */
export async function markRefunded(tx: Queryable, orderId: string, actorId?: string) {
  const order = await lockOrder(tx, orderId, PAID);
  if (!order || order.status === "refunded") return;
  const arrived = order.status === "shipped" || order.status === "delivered";
  const toDo = await stopJob(tx, order);
  if (toDo) await addNote(tx, orderId, toDo);
  const refunded = await moveOrder(
    tx,
    orderId,
    "refunded",
    arrived ? "We refunded your order in full." : "Your order was cancelled and refunded in full.",
    { actorId },
  );
  // The customer shouldn't read "going into production" after this.
  await dropUnsent(tx, orderId, "placed", "approved", "refunded");
  if (!arrived) await dropUnsent(tx, orderId, "shipped");
  // Asks to check it or pass it on. Unless a refund failed, which someone still has to read.
  if (!order.failedRefundId) await dropUnsent(tx, orderId, "admins");
  await emailCustomer(tx, refunded, "refunded");
}

/** Such as for one bad part. The order carries on. `refundedCents` is everything so far. */
export async function addPartialRefund(tx: Queryable, orderId: string, refundedCents: number) {
  const order = await lockOrder(tx, orderId, PAID);
  // Stripe can report it after the rest was refunded too.
  if (!order || order.status === "refunded" || order.refundedCents >= refundedCents) return;
  const [now] = await tx
    .update(orders)
    .set({ refundedCents })
    .where(eq(orders.id, orderId))
    .returning();
  await dropUnsent(tx, orderId, "refunded"); // It has an older amount.
  await emailCustomer(tx, now, "refunded");
  const message = `We've refunded ${formatCents(refundedCents)} of your payment.`;
  await tx.insert(orderEvents).values({ orderId, message, visibleToCustomer: true });
}

/** A bank can turn a refund down days after Stripe accepted it. */
export async function reportFailedRefund(
  tx: Queryable,
  orderId: string,
  { refundId, cents }: { refundId: string; cents: number },
) {
  const order = await lockOrder(tx, orderId, PAID);
  if (!order || order.failedRefundId === refundId) return;
  await tx.update(orders).set({ failedRefundId: refundId }).where(eq(orders.id, orderId));
  const problem = `The bank turned down a refund of ${formatCents(cents)}. The customer needs it another way.`;
  await addNote(tx, orderId, problem);
  await emailAdmins(tx, order, `A refund for order ${order.number} failed`, problem);
}
