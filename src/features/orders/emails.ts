/** Writes the emails about an order. `outbox.ts` sends them. */
import "server-only";
import { eq } from "drizzle-orm";
import { shipments, user, type orders, type Queryable } from "@/db";
import { formatCents, formatDate } from "@/lib/format";
import { env } from "@/server/env";
import { queueEmail } from "./outbox";
import { itemsOf } from "./place-order";
import { trackingUrl } from "./status";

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
        subject:
          order.status === "refunded"
            ? `Order ${number} was refunded`
            : `Order ${number}: part of your payment was returned`,
        body: [
          `We refunded ${order.status === "refunded" ? "your payment in full" : `${formatCents(order.refundedCents)} of your payment`}. Your bank may take 5 to 10 days to show it.`,
        ],
      };
  }
}

export async function emailCustomer(tx: Queryable, order: Order, kind: CustomerEmail) {
  const { subject, body } = await write(tx, kind, order);
  const page = `${env().APP_URL}/orders/${order.id}?token=${order.accessToken}`;
  await queueEmail(tx, order.id, kind, {
    to: order.contactEmail,
    subject,
    text: [
      ...body,
      `Follow your order:\n${page}`,
      `Questions? Write to ${env().SUPPORT_EMAIL} and mention order ${order.number}.`,
    ].join("\n\n"),
  });
}

/** For when an order needs a person. */
export async function emailAdmins(tx: Queryable, order: Order, subject: string, reason: string) {
  const admins = await tx.select({ to: user.email }).from(user).where(eq(user.role, "admin"));
  const text = `${reason}\n${env().APP_URL}/admin/orders/${order.id}`;
  for (const { to } of admins) await queueEmail(tx, order.id, "admins", { to, subject, text });
}
