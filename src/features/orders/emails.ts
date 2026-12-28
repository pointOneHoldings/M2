/** Plain-text emails about an order. */
import "server-only";
import { eq } from "drizzle-orm";
import { db, orders, shipments } from "@/db";
import { formatCents, formatDate } from "@/lib/format";
import { siteConfig } from "@/lib/site";
import { sendEmail } from "@/server/email";
import { env } from "@/server/env";
import { addNote } from "./lifecycle";
import { itemsOf } from "./place-order";
import { trackingUrl } from "./status";

export type CustomerEmail = "placed" | "approved" | "shipped" | "refunded";

async function write(kind: CustomerEmail, order: typeof orders.$inferSelect) {
  const { number, estimatedShipDate } = order;
  const ships = estimatedShipDate
    ? `We expect to ship it by ${formatDate(estimatedShipDate)}.`
    : "We'll email you when it ships.";
  switch (kind) {
    case "placed": {
      const lines = (await itemsOf(order.id)).map(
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
      const boxes = await db().select().from(shipments).where(eq(shipments.orderId, order.id));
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
        body: [
          `We cancelled your order and refunded ${formatCents(order.totalCents)}. Your bank may take 5 to 10 days to show it.`,
        ],
      };
  }
}

/** Never throws: the order is already changed, so a lost email becomes a note for us instead. */
export async function emailCustomer(orderId: string, kind: CustomerEmail) {
  try {
    const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
    const { subject, body } = await write(kind, order);
    const page = `${env().APP_URL}/orders/${order.id}?token=${order.accessToken}`;
    await sendEmail({
      to: order.contactEmail,
      subject,
      text: [
        ...body,
        `Follow your order:\n${page}`,
        `Questions? Write to ${siteConfig.supportEmail} and mention order ${order.number}.`,
      ].join("\n\n"),
    });
  } catch (error) {
    console.error(`Could not email the customer (${kind}) about order ${orderId}`, error);
    await addNote(db(), orderId, `The "${kind}" email to the customer couldn't be sent.`);
  }
}
