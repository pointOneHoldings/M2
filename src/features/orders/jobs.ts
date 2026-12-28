/**
 * Handing work to the shop.
 *
 * The shop gets an email with a link to a job sheet: what to make, the CAD files and where to
 * ship it. It never shows what the customer paid. How the shop wants to receive work isn't
 * agreed yet, so this file is the only one to change when it is.
 */
import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  db,
  files,
  orderEvents,
  orderItems,
  orders,
  parts,
  productionJobs,
  quotes,
  shipments,
} from "@/db";
import { formatDate, plural } from "@/lib/format";
import { sendEmail } from "@/server/email";
import { env } from "@/server/env";
import { addNote, lockOrder, moveOrder } from "./lifecycle";
import { sendOnce } from "./notices";
import { itemsOf } from "./place-order";

export const jobSheetUrl = (accessToken: string) => `${env().APP_URL}/jobs/${accessToken}`;

export type SendResult = "sent" | "failed" | "no_address" | "wrong_status";

/** Emails the job and moves the order into production. Sending it again needs `again`. */
export async function sendJob(
  orderId: string,
  { again = false, actorId }: { again?: boolean; actorId?: string } = {},
): Promise<SendResult> {
  const to = env().SHOP_EMAIL;
  if (!to) return "no_address";
  try {
    return await db().transaction(async (tx) => {
      const order = await lockOrder(tx, orderId, again ? ["paid", "in_production"] : ["paid"]);
      if (!order) return "wrong_status";
      const [job] = await tx
        .select()
        .from(productionJobs)
        .where(eq(productionJobs.orderId, orderId));
      const items = await itemsOf(orderId, tx);
      const pieces = items.reduce((total, item) => total + item.quantity, 0);
      // The order stays locked while this sends, so two requests can't both send it.
      await sendEmail({
        key: again ? undefined : `${orderId}/job`,
        to,
        subject: `Job ${order.number}: ${plural(items.length, "part")}, ${plural(pieces, "piece")}`,
        text: [
          `Job ${order.number} is ready to make.`,
          order.estimatedShipDate && `Please ship it by ${formatDate(order.estimatedShipDate)}.`,
          `Files, materials, quantities and the shipping address:\n${jobSheetUrl(job.accessToken)}`,
          "Please ship in plain packaging, without prices. When it ships, enter the tracking number on that page.",
        ]
          .filter(Boolean)
          .join("\n\n"),
      });
      await tx
        .update(productionJobs)
        .set({ sentTo: to, sentAt: new Date(), error: null })
        .where(eq(productionJobs.orderId, orderId));
      await addNote(tx, orderId, `Job sent to ${to}.`, actorId);
      if (order.status === "paid")
        await moveOrder(tx, orderId, "in_production", "We sent your order to production.", {
          actorId,
        });
      return "sent";
    });
  } catch (error) {
    console.error(`Could not send the job for order ${orderId}`, error);
    await db()
      .update(productionJobs)
      .set({ error: error instanceof Error ? error.message.slice(0, 500) : "Unknown error" })
      .where(eq(productionJobs.orderId, orderId));
    return "failed";
  }
}

/** Tells the shop to stop a refunded job, or tells us to when an email isn't enough. */
export const cancelJob = (orderId: string) =>
  sendOnce(orderId, "stop_job", ["refunded"], async ({ number }, tx, key) => {
    const [job] = await tx.select().from(productionJobs).where(eq(productionJobs.orderId, orderId));
    const boxes = await tx.select().from(shipments).where(eq(shipments.orderId, orderId));
    if (boxes.some((box) => box.deliveredAt)) return;
    if (boxes.length > 0)
      return addNote(tx, orderId, "Some of it had shipped. If more is being made, call the shop.");
    if (!job?.sentTo) {
      const started = and(
        eq(orderEvents.orderId, orderId),
        eq(orderEvents.status, "in_production"),
      );
      const byHand = (await tx.select().from(orderEvents).where(started)).length > 0;
      // A failed email may still have arrived, as when the answer was too slow.
      if (byHand || job?.error)
        await addNote(tx, orderId, "The shop may have this job, so call them to stop.");
      return;
    }
    await sendEmail({
      key,
      to: job.sentTo,
      subject: `STOP job ${number}: cancelled`,
      text: `Job ${number} was cancelled. Please stop work on it and don't ship it. Reply if any of it is already made.`,
    });
    await addNote(tx, orderId, `Told ${job.sentTo} to stop.`);
  });

/** The job sheet stops working once an order is refunded. */
const isOpenJob = (accessToken: string) =>
  and(
    eq(productionJobs.accessToken, accessToken),
    inArray(orders.status, ["paid", "in_production", "shipped", "delivered"]),
  );

const drawings = alias(files, "drawings");

/** No prices and no customer email: the shop doesn't need them. */
export async function getJob(accessToken: string) {
  const [job] = await db()
    .select({
      orderId: orders.id,
      number: orders.number,
      status: orders.status,
      estimatedShipDate: orders.estimatedShipDate,
      shippingAddress: orders.shippingAddress,
      shipping: orders.shipping,
    })
    .from(productionJobs)
    .innerJoin(orders, eq(orders.id, productionJobs.orderId))
    .where(isOpenJob(accessToken));
  if (!job) return null;
  const items = await db()
    .select({
      id: orderItems.id,
      partName: orderItems.partName,
      description: orderItems.description,
      configuration: orderItems.configuration,
      analysis: orderItems.analysis,
      quantity: orderItems.quantity,
      shippingAgreed: isNotNull(quotes.shippingCents).mapWith(Boolean),
      fileName: files.name,
      drawingKey: drawings.storageKey,
    })
    .from(orderItems)
    .innerJoin(quotes, eq(quotes.id, orderItems.quoteId))
    .innerJoin(parts, eq(parts.id, orderItems.partId))
    .innerJoin(files, eq(files.id, parts.sourceFileId))
    .leftJoin(drawings, eq(drawings.id, parts.svgFileId))
    .where(eq(orderItems.orderId, job.orderId))
    .orderBy(orderItems.partName, orderItems.id);
  const boxes = await db()
    .select()
    .from(shipments)
    .where(eq(shipments.orderId, job.orderId))
    .orderBy(shipments.shippedAt);
  return { ...job, items, shipments: boxes };
}
export type Job = NonNullable<Awaited<ReturnType<typeof getJob>>>;

export async function getJobFile(accessToken: string, itemId: string) {
  const [file] = await db()
    .select({ storageKey: files.storageKey, name: files.name })
    .from(productionJobs)
    .innerJoin(orders, eq(orders.id, productionJobs.orderId))
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(parts, eq(parts.id, orderItems.partId))
    .innerJoin(files, eq(files.id, parts.sourceFileId))
    .where(and(isOpenJob(accessToken), eq(orderItems.id, itemId)));
  return file ?? null;
}
