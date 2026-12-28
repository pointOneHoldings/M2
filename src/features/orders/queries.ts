import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Address } from "@/contracts/address";
import { db, files, orderEvents, orderItems, orders, parts, productionJobs, shipments } from "@/db";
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
    .orderBy(asc(orderItems.id));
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

/** Finished checkouts, newest first. */
export const listOrders = (ownerId: string) => listPaid(eq(orders.ownerId, ownerId));

async function listPaid(where?: SQL) {
  const rows = await db()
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
    .where(and(isNotNull(orders.paidAt), where))
    .orderBy(desc(orders.number))
    .limit(200);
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
  return rows.map((row) => ({ ...row, items: items.filter((item) => item.orderId === row.id) }));
}
export type OrderSummary = Awaited<ReturnType<typeof listPaid>>[number];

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

export async function listOrdersForAdmin(status?: OrderStatus) {
  await requireAdmin();
  return listPaid(status && eq(orders.status, status));
}

export async function getOrderForAdmin(orderId: string) {
  await requireAdmin();
  if (!z.uuid().safeParse(orderId).success) return null;
  const [row] = await db()
    .select()
    .from(orders)
    .leftJoin(productionJobs, eq(productionJobs.orderId, orders.id))
    .where(eq(orders.id, orderId));
  return row ? { ...(await withDetails(row.orders)), job: row.production_jobs } : null;
}
