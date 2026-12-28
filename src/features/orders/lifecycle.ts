/**
 * How an order moves from one status to the next.
 *
 * pending_payment → paid → in_production → shipped → delivered
 *
 * Large orders stop at in_review between payment and production. An unpaid order can be
 * cancelled, and a paid one refunded. Each step locks the order and checks where it is, so doing
 * something twice changes nothing.
 */
import "server-only";
import { and, eq, inArray, isNotNull, max, ne } from "drizzle-orm";
import {
  cartItems,
  carts,
  db,
  orderEvents,
  orderItems,
  orders,
  productionJobs,
  quotes,
  shipments,
  type Queryable,
} from "@/db";
import { getActiveRateCard } from "@/features/pricing";
import { formatCents } from "@/lib/format";
import { addBusinessDays } from "@/lib/business-days";
import type { OrderStatus } from "./status";
import type { Payment } from "./stripe";

type Order = typeof orders.$inferSelect;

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
) {
  await tx
    .update(orders)
    .set({ ...changes, status })
    .where(eq(orders.id, orderId));
  await tx
    .insert(orderEvents)
    .values({ orderId, status, message, visibleToCustomer: true, actorId });
}

/** For us only. */
export const addNote = (tx: Queryable, orderId: string, message: string, actorId?: string) =>
  tx.insert(orderEvents).values({ orderId, message, actorId });

async function shipDate(tx: Queryable, orderId: string) {
  const [{ days }] = await tx
    .select({ days: max(quotes.productionDays) })
    .from(orderItems)
    .innerJoin(quotes, eq(quotes.id, orderItems.quoteId))
    .where(eq(orderItems.orderId, orderId));
  return addBusinessDays(new Date(), days ?? 0);
}

/** Another paid order for the very same prices, as when two old payment pages both get paid. */
async function paidTwin(tx: Queryable, orderId: string) {
  const [twin] = await tx
    .select({ number: orders.number })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(quotes, eq(quotes.id, orderItems.quoteId))
    .where(
      and(
        ne(orders.id, orderId),
        isNotNull(orders.paidAt),
        eq(quotes.source, "instant"), // A custom quote may be ordered again on purpose.
        inArray(
          orderItems.quoteId,
          tx
            .select({ id: orderItems.quoteId })
            .from(orderItems)
            .where(eq(orderItems.orderId, orderId)),
        ),
      ),
    )
    .limit(1);
  return twin?.number;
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
  const twin = await paidTwin(tx, orderId);
  if (twin) notes.push(`The same parts were already paid for in order ${twin}.`);
  const limit = (await getActiveRateCard(tx))?.reviewOrderCents;
  if (limit != null && order.subtotalCents >= limit)
    notes.push(`Parts come to ${formatCents(limit)} or more.`);

  const held = notes.length > 0;
  await moveOrder(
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
  await tx.insert(productionJobs).values({ orderId });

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
  if (!(await lockOrder(tx, orderId, ["pending_payment"]))) return false;
  await moveOrder(
    tx,
    orderId,
    "cancelled",
    "This checkout wasn't finished, so nothing was charged.",
  );
  return true;
}

export const approveOrder = (orderId: string, actorId: string) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["in_review"]))) return false;
    await moveOrder(tx, orderId, "paid", "We checked your order and it's ready for production.", {
      actorId,
      estimatedShipDate: await shipDate(tx, orderId),
    });
    return true;
  });

export const startProduction = (orderId: string, actorId: string) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["paid"]))) return false;
    await moveOrder(tx, orderId, "in_production", "Your parts are in production.", { actorId });
    return true;
  });

/** Can be repeated with another tracking number, for an order in several boxes. */
export const shipOrder = (
  orderId: string,
  { carrier, trackingNumber }: { carrier: string; trackingNumber: string },
  actorId: string,
) =>
  db().transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId, ["in_production", "shipped"]))) return false;
    const same = and(eq(shipments.orderId, orderId), eq(shipments.trackingNumber, trackingNumber));
    if ((await tx.select().from(shipments).where(same)).length > 0) return false;
    await tx.insert(shipments).values({ orderId, carrier, trackingNumber, shippedAt: new Date() });
    await moveOrder(
      tx,
      orderId,
      "shipped",
      `Shipped with ${carrier}, tracking number ${trackingNumber}.`,
      { actorId },
    );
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

/** Records a refund that Stripe has made. Returns the status before it, or null if already done. */
export async function markRefunded(
  tx: Queryable,
  orderId: string,
  actorId?: string,
): Promise<OrderStatus | null> {
  const order = await lockOrder(tx, orderId, [
    "in_review",
    "paid",
    "in_production",
    "shipped",
    "delivered",
  ]);
  if (!order) return null;
  const arrived = order.status === "shipped" || order.status === "delivered";
  await moveOrder(
    tx,
    orderId,
    "refunded",
    arrived ? "We refunded your order in full." : "Your order was cancelled and refunded in full.",
    { actorId },
  );
  return order.status;
}

/** Such as for one bad part. The order carries on. `refundedCents` is everything so far. */
export async function addPartialRefund(tx: Queryable, orderId: string, refundedCents: number) {
  const message = `We've refunded ${formatCents(refundedCents)} of your payment.`;
  await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId)).for("update");
  const same = and(eq(orderEvents.orderId, orderId), eq(orderEvents.message, message));
  if ((await tx.select().from(orderEvents).where(same)).length > 0) return;
  await tx.insert(orderEvents).values({ orderId, message, visibleToCustomer: true });
}
