/** Plain-text emails about an order. */
import "server-only";
import { eq } from "drizzle-orm";
import { db, orders, shipments, user, type Queryable } from "@/db";
import { formatCents, formatDate } from "@/lib/format";
import { siteConfig } from "@/lib/site";
import { sendEmail } from "@/server/email";
import { env } from "@/server/env";
import { addNote, lockOrder } from "./lifecycle";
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
        subject: `Order ${number} was refunded`,
        body: [
          `We refunded ${formatCents(order.totalCents)}, the full amount. Your bank may take 5 to 10 days to show it.`,
        ],
      };
  }
}

async function send(tx: Queryable, kind: CustomerEmail, order: Order) {
  const { subject, body } = await write(tx, kind, order);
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
}

async function noteFailure(orderId: string, kind: CustomerEmail, error: unknown) {
  console.error(`Could not email the customer (${kind}) about order ${orderId}`, error);
  await addNote(db(), orderId, `The "${kind}" email to the customer couldn't be sent.`);
}

/** Never throws: the order is already changed, so a lost email becomes a note for us instead. */
export async function emailCustomer(orderId: string, kind: CustomerEmail) {
  try {
    const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
    await send(db(), kind, order);
  } catch (error) {
    await noteFailure(orderId, kind, error);
  }
}

/** Sends the "order received" email once. True when this call was the one that sent it. */
export async function confirmOrder(orderId: string): Promise<boolean> {
  try {
    return await db().transaction(async (tx) => {
      const order = await lockOrder(tx, orderId, ["in_review", "paid", "in_production"]);
      if (!order || order.confirmationSentAt) return false;
      // The order stays locked while this sends, so two requests can't both send it.
      await send(tx, "placed", order);
      await tx.update(orders).set({ confirmationSentAt: new Date() }).where(eq(orders.id, orderId));
      return true;
    });
  } catch (error) {
    await noteFailure(orderId, "placed", error);
    return false;
  }
}

/** Tells the admins about a paid order that won't move until a person does something. Never throws. */
export async function askForHelp(orderId: string) {
  try {
    const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
    const admins = await db().select({ to: user.email }).from(user).where(eq(user.role, "admin"));
    const subject =
      order.status === "in_review"
        ? `Order ${order.number} needs checking`
        : `Order ${order.number} wasn't sent to the shop`;
    const text = `It's paid for and waiting for you:\n${env().APP_URL}/admin/orders/${orderId}`;
    await Promise.all(admins.map(({ to }) => sendEmail({ to, subject, text })));
  } catch (error) {
    console.error(`Could not email us about order ${orderId}`, error);
  }
}
