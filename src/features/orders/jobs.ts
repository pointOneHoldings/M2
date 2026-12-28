/**
 * Handing work to the shop.
 *
 * The shop gets an email with a link to a job sheet: what to make, the CAD files and where to
 * ship it. It never shows what the customer paid. How the shop wants to receive work isn't
 * agreed yet, so this file is the only one to change when it is.
 */
import "server-only";
import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  db,
  files,
  orderEmails,
  orderEvents,
  orderItems,
  orders,
  parts,
  quotes,
  shipments,
  type Queryable,
} from "@/db";
import { formatDate, plural } from "@/lib/format";
import { env } from "@/server/env";
import { dropUnsent, queueEmail, retryEmails } from "./outbox";
import { itemsOf, type PlacedOrder } from "./place-order";

/** False when there's no address, so a person has to pass the job sheet on. */
export async function queueJob(tx: Queryable, order: PlacedOrder): Promise<boolean> {
  const to = env().SHOP_EMAIL;
  if (!to) return false;
  // One that's still trying goes out instead of a second one, unless the address changed.
  const waiting = and(eq(orderEmails.kind, "job"), eq(orderEmails.to, to));
  if ((await retryEmails(tx, order.id, waiting)) > 0) return true;
  const elsewhere = await tx
    .selectDistinct({ to: orderEmails.to })
    .from(orderEmails)
    .where(
      and(
        eq(orderEmails.orderId, order.id),
        eq(orderEmails.kind, "job"),
        ne(orderEmails.to, to),
        isNotNull(orderEmails.triedAt),
      ),
    );
  for (const old of elsewhere)
    await tx.insert(orderEvents).values({
      orderId: order.id,
      message: `${old.to} may have this job from before the shop's address changed. Tell them not to make it.`,
    });
  await dropUnsent(tx, order.id, "job");
  const items = await itemsOf(order.id, tx);
  const pieces = items.reduce((total, item) => total + item.quantity, 0);
  await queueEmail(tx, order.id, "job", {
    to,
    subject: `Job ${order.number}: ${plural(items.length, "part")}, ${plural(pieces, "piece")}`,
    text: [
      `Job ${order.number} is ready to make.`,
      order.estimatedShipDate && `Please ship it by ${formatDate(order.estimatedShipDate)}.`,
      `Files, materials, quantities and the shipping address:\n${env().APP_URL}/jobs/${order.jobToken}`,
      "Please ship in plain packaging, without prices. When it ships, enter the tracking number on that page.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
  return true;
}

/** Stops a job that's being refunded. Returns what a person still has to do, if anything. */
export async function stopJob(tx: Queryable, order: PlacedOrder): Promise<string | null> {
  if (order.status === "delivered") return null;
  const jobEmails = and(eq(orderEmails.orderId, order.id), eq(orderEmails.kind, "job"));
  const jobs = await tx.select().from(orderEmails).where(jobEmails).for("update");
  // None may go out after the stop.
  await dropUnsent(tx, order.id, "job");
  const boxes = await tx.select().from(shipments).where(eq(shipments.orderId, order.id));
  if (boxes.length > 0) return "Some of it had shipped. If more is being made, call the shop.";
  // A failed try may still have arrived, as when the answer was too slow.
  const told = new Set(jobs.filter((email) => email.triedAt).map((email) => email.to));
  for (const to of told)
    await queueEmail(tx, order.id, "stop_job", {
      to,
      subject: `STOP job ${order.number}: cancelled`,
      text: `Job ${order.number} was cancelled. Please stop work on it and don't ship it. Reply if any of it is already made.`,
    });
  if (jobs.length > 0) return null;
  const started = and(eq(orderEvents.orderId, order.id), eq(orderEvents.status, "in_production"));
  const byHand = await tx.select().from(orderEvents).where(started);
  return byHand.length > 0 ? "The shop may have this job, so call them to stop." : null;
}

/** The job sheet stops working once an order is refunded. */
const isOpenJob = (jobToken: string) =>
  and(
    eq(orders.jobToken, jobToken),
    inArray(orders.status, ["paid", "in_production", "shipped", "delivered"]),
  );

/** Null unless the job was called off, so the shop sees that instead of a missing page. */
export async function getCancelledJob(jobToken: string) {
  const [job] = await db()
    .select({ number: orders.number })
    .from(orders)
    .where(and(eq(orders.jobToken, jobToken), eq(orders.status, "refunded")));
  return job ?? null;
}

const drawings = alias(files, "drawings");

/** No prices and no customer email: the shop doesn't need them. */
export async function getJob(jobToken: string) {
  const [job] = await db()
    .select({
      orderId: orders.id,
      number: orders.number,
      status: orders.status,
      estimatedShipDate: orders.estimatedShipDate,
      shippingAddress: orders.shippingAddress,
      shipping: orders.shipping,
    })
    .from(orders)
    .where(isOpenJob(jobToken));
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

export async function getJobFile(jobToken: string, itemId: string) {
  const [file] = await db()
    .select({ storageKey: files.storageKey, name: files.name })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(parts, eq(parts.id, orderItems.partId))
    .innerJoin(files, eq(files.id, parts.sourceFileId))
    .where(and(isOpenJob(jobToken), eq(orderItems.id, itemId)));
  return file ?? null;
}
