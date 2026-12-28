/** Plain-text emails about an order. */
import "server-only";
import { eq } from "drizzle-orm";
import { db, orders, shipments, user, type Queryable } from "@/db";
import { formatCents, formatDate } from "@/lib/format";
import { siteConfig } from "@/lib/site";
import { sendEmail } from "@/server/email";
import { env } from "@/server/env";
import { addNote, PAID } from "./lifecycle";
import { sendOnce } from "./notices";
import { itemsOf } from "./place-order";
import { trackingUrl, type OrderStatus } from "./status";

type Order = typeof orders.$inferSelect;
export type CustomerEmail = "placed" | "approved" | "shipped" | "refunded";

async function write(tx: Queryable, kind: CustomerEmail, order: Order) {
  const { number, estimatedShipDate } = order;
  const ships = estimatedShipDate
    ? `We expect to ship it by ${formatDate(estimatedShipDate)}.`
    : "We'll email you when it ships.";
  switch (kind) {
    case "placed": {
      const lines = (await itemsOf(order.id, tx)).map(
        (item) =>
          `${item.quantity} × ${item.partName}: ${formatCents(item.totalCents)}\n  ${item.description}`,
      );
      return {
        subject: `Order ${number} received`,
        body: [
          order.status === "in_review"
            ? "Thank you for your order. A person is checking it before production, and we'll email you when it's approved."
            : `Thank you for your order. ${ships}`,
          lines.join("\n"),
          [
            `Parts: ${formatCents(order.subtotalCents)}`,
            `Shipping: ${formatCents(order.shippingCents)}`,
            `Tax: ${formatCents(order.taxCents)}`,
            `Total: ${formatCents(order.totalCents)}`,
            ...(order.poNumber ? [`PO number: ${order.poNumber}`] : []),
          ].join("\n"),
        ],
      };
    }
    case "approved":
      return {
        subject: `Order ${number} is approved`,
        body: [`We checked your order and it's going into production. ${ships}`],
      };
    case "shipped": {
      const boxes = await tx.select().from(shipments).where(eq(shipments.orderId, order.id));
      const tracking = boxes.map(({ carrier, trackingNumber }) =>
        [`${carrier} ${trackingNumber}`, trackingUrl(carrier, trackingNumber)]
          .filter(Boolean)
          .join("\n"),
      );
      return {
        subject: `Order ${number} has shipped`,
        body: ["Your parts are on the way.", ...tracking],
      };
    }
    case "refunded":
      return {
        subject: `Order ${number} was refunded`,
        body: ["We refunded your payment in full. Your bank may take 5 to 10 days to show it."],
      };
  }
}

async function send(tx: Queryable, kind: CustomerEmail, order: Order, key?: string) {
  const { subject, body } = await write(tx, kind, order);
  const page = `${env().APP_URL}/orders/${order.id}?token=${order.accessToken}`;
  await sendEmail({
    key,
    to: order.contactEmail,
    subject,
    text: [
      ...body,
      `Follow your order:\n${page}`,
      `Questions? Write to ${siteConfig.supportEmail} and mention order ${order.number}.`,
    ].join("\n\n"),
  });
}

/** Never throws: the order is already changed, so a lost email becomes a note for us instead. */
export async function emailCustomer(orderId: string, kind: CustomerEmail) {
  try {
    const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
    await send(db(), kind, order);
  } catch (error) {
    console.error(`Could not email the customer (${kind}) about order ${orderId}`, error);
    await addNote(db(), orderId, `The "${kind}" email to the customer couldn't be sent.`);
  }
}

export const confirmOrder = (orderId: string) =>
  sendOnce(
    orderId,
    "placed",
    PAID.filter((status) => status !== "refunded"),
    (order, tx, key) => send(tx, "placed", order, key),
  );

export const confirmRefund = (orderId: string) =>
  sendOnce(orderId, "refunded", ["refunded"], (order, tx, key) => send(tx, "refunded", order, key));

/** One notice for each admin, so a bad address doesn't send the others copies. */
async function emailAdmins(
  orderId: string,
  kind: string,
  from: OrderStatus[],
  write: (order: Order) => { subject: string; reason: string },
) {
  const admins = await db()
    .select({ id: user.id, to: user.email })
    .from(user)
    .where(eq(user.role, "admin"));
  let failure: unknown;
  // One at a time: each needs the order's lock, and waiting for it would hold a connection.
  for (const { id, to } of admins) {
    try {
      await sendOnce(orderId, `${kind}:${id}`, from, async (order, _, key) => {
        const { subject, reason } = write(order);
        const text = `${reason}\n${env().APP_URL}/admin/orders/${orderId}`;
        await sendEmail({ key, to, subject, text });
      });
    } catch (error) {
      failure = error;
    }
  }
  if (failure) throw failure;
}

/** For a paid order that won't move until a person does something. */
export const askForHelp = (orderId: string) =>
  emailAdmins(orderId, "needs_help", ["in_review", "paid"], ({ number, status }) => ({
    subject:
      status === "in_review"
        ? `Order ${number} needs checking`
        : `Order ${number} wasn't sent to the shop`,
    reason: "It's paid for and waiting for you:",
  }));

/** A bank can turn a refund down days after Stripe accepted it. */
export async function reportFailedRefund(orderId: string, refundId: string, cents: number) {
  const kind = `refund_failed:${refundId}`;
  const reason = `The bank turned down a refund of ${formatCents(cents)}. The customer needs it another way.`;
  await sendOnce(orderId, kind, PAID, (_, tx) => addNote(tx, orderId, reason));
  await emailAdmins(orderId, kind, PAID, ({ number }) => ({
    subject: `A refund for order ${number} failed`,
    reason,
  }));
}
