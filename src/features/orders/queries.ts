import "server-only";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Address } from "@/contracts/address";
import { db, files, orderEmails, orderEvents, orderItems, orders, parts, shipments } from "@/db";
import { storage } from "@/server/storage";
import { requireAdmin, type CurrentUser } from "@/server/session";
import type { OrderStatus } from "./status";

async function withDetails(order: typeof orders.$inferSelect) {
  const items = await db()
    .select({ item: orderItems, svgKey: files.storageKey })
    .from(orderItems)
    .innerJoin(parts, eq(parts.id, orderItems.partId))
    .leftJoin(files, eq(files.id, parts.svgFileId))
    .where(eq(orderItems.orderId, order.id))
    .orderBy(asc(orderItems.partName), asc(orderItems.id));
  const events = await db()
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id))
    .orderBy(desc(orderEvents.createdAt));
  const boxes = await db()
    .select()
    .from(shipments)
    .where(eq(shipments.orderId, order.id))
    .orderBy(asc(shipments.shippedAt));
  return {
    order,
    items: await Promise.all(
      items.map(async ({ item, svgKey }) => ({
        ...item,
        svgUrl: svgKey && (await storage().signDownload({ key: svgKey })),
      })),
    ),
    events,
    shipments: boxes,
  };
}
export type OrderDetails = Awaited<ReturnType<typeof withDetails>>;

/** For the owner, or anyone with the link from the email. Null for everyone else. */
export async function getOrder(orderId: string, user: CurrentUser | null, token?: string) {
  if (!z.uuid().safeParse(orderId).success) return null;
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return null;
  const isOwner = user?.id === order.ownerId;
  if (!isOwner && token !== order.accessToken) return null;
  const details = await withDetails(order);
  return { ...details, isOwner, events: details.events.filter((e) => e.visibleToCustomer) };
}

const PAGE_SIZE = 50;

/** Finished checkouts, newest first. `before` is an order number, for the next page. */
export const listOrders = (ownerId: string, before?: number) =>
  listPaid(eq(orders.ownerId, ownerId), before);

async function listPaid(where?: SQL, before?: number) {
  const found = await db()
    .select({
      id: orders.id,
      number: orders.number,
      status: orders.status,
      totalCents: orders.totalCents,
      paidAt: orders.paidAt,
      estimatedShipDate: orders.estimatedShipDate,
      contactEmail: orders.contactEmail,
    })
    .from(orders)
    .where(and(isNotNull(orders.paidAt), where, before ? lt(orders.number, before) : undefined))
    .orderBy(desc(orders.number))
    .limit(PAGE_SIZE + 1);
  const rows = found.slice(0, PAGE_SIZE);
  const items = await db()
    .select({
      orderId: orderItems.orderId,
      partName: orderItems.partName,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        rows.map((row) => row.id),
      ),
    );
  return {
    orders: rows.map((row) => ({
      ...row,
      items: items.filter((item) => item.orderId === row.id),
    })),
    /** Where the next page starts, or null at the end. */
    older: found.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].number : null,
  };
}
export type OrderPage = Awaited<ReturnType<typeof listPaid>>;

/** Reads `?before=` from a page's address. */
export const beforeParam = (value: string | string[] | undefined) =>
  z.coerce.number().int().positive().max(2_147_483_647).safeParse(value).data;

/** Fills in the checkout form for someone who has ordered before. */
export async function lastDelivery(
  ownerId: string,
): Promise<{ contactEmail: string; address: Address } | null> {
  const [last] = await db()
    .select({ contactEmail: orders.contactEmail, address: orders.shippingAddress })
    .from(orders)
    .where(eq(orders.ownerId, ownerId))
    .orderBy(desc(orders.number))
    .limit(1);
  return last ?? null;
}

export async function listOrdersForAdmin(status?: OrderStatus, before?: number) {
  await requireAdmin();
  return listPaid(status && eq(orders.status, status), before);
}

/** Orders that don't move until a person does something. */
export async function countWaitingOrders() {
  await requireAdmin();
  const rows = await db()
    .select({ status: orders.status, orders: count() })
    .from(orders)
    .where(inArray(orders.status, ["in_review", "paid"]))
    .groupBy(orders.status);
  const waiting = (status: OrderStatus) => rows.find((row) => row.status === status)?.orders ?? 0;
  // The estimate is a day, so an order is late once that day is over.
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [late] = await db()
    .select({ orders: count() })
    .from(orders)
    .where(and(eq(orders.status, "in_production"), lt(orders.estimatedShipDate, yesterday)));
  // Sending takes seconds, so one that's still here after minutes was forgotten or failed.
  const minutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  const unsent = await db()
    .selectDistinct({ orderId: orderEmails.orderId })
    .from(orderEmails)
    .where(
      and(
        isNull(orderEmails.sentAt),
        or(isNotNull(orderEmails.error), lt(orderEmails.createdAt, minutesAgo)),
      ),
    );
  return {
    toReview: waiting("in_review"),
    toSend: waiting("paid"),
    late: late.orders,
    /** Orders with an email that failed or was never tried. */
    unsent: unsent.map(({ orderId }) => orderId),
  };
}

export async function getOrderForAdmin(orderId: string) {
  await requireAdmin();
  if (!z.uuid().safeParse(orderId).success) return null;
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return null;
  const emails = await db()
    .select({
      id: orderEmails.id,
      kind: orderEmails.kind,
      to: orderEmails.to,
      subject: orderEmails.subject,
      sentAt: orderEmails.sentAt,
      error: orderEmails.error,
    })
    .from(orderEmails)
    .where(eq(orderEmails.orderId, orderId))
    .orderBy(desc(orderEmails.createdAt));
  return { ...(await withDetails(order)), emails };
}
