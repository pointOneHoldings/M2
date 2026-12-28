"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, orderItems, orders, quotes } from "@/db";
import { addPart } from "@/features/cart";
import { getCurrentUser } from "@/server/session";
import { closeUnpaidOrders, recordPayment, startPayment } from "./payments";
import { checkoutSchema, placeOrder, type CheckoutInput } from "./place-order";
import { stripe, stripeErrorCode } from "./stripe";

export type CheckoutResult = { ok: true; url: string } | { ok: false; message: string };

/** Makes the order and returns the payment page to go to. */
export async function checkOut(input: CheckoutInput): Promise<CheckoutResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Your cart has expired. Please add your parts again." };
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return { ok: false, message: `Please check your details: ${issue.message}.` };
  }
  try {
    const paidOrderId = await closeUnpaidOrders(user.id);
    if (paidOrderId) return { ok: true, url: `/orders/${paidOrderId}` };
    const placed = await placeOrder(user.id, parsed.data);
    if ("message" in placed) {
      revalidatePath("/cart");
      return { ok: false, message: placed.message };
    }
    return { ok: true, url: await startPayment(placed.order) };
  } catch (error) {
    if (stripeErrorCode(error) === "customer_tax_location_invalid")
      return {
        ok: false,
        message: "We couldn't find that address. Please check the state and ZIP code.",
      };
    console.error("Checkout failed", error);
    return {
      ok: false,
      message:
        "We couldn't open the payment page. If you already paid, your order is under Orders in your account. Otherwise, please try again.",
    };
  }
}

/** The pretend payment page's button. */
export async function payWithTestCard(orderId: string) {
  const id = z.uuid().parse(orderId);
  const user = await getCurrentUser();
  if (stripe() || !user) throw new Error("Test payments are switched off");
  const [order] = await db()
    .select()
    .from(orders)
    .where(
      and(eq(orders.id, id), eq(orders.ownerId, user.id), eq(orders.status, "pending_payment")),
    );
  if (order) {
    await recordPayment({
      orderId: id,
      paymentIntentId: null,
      paidCents: order.totalCents,
      taxCents: 0,
    });
    revalidatePath("/", "layout"); // The header counts what's in the cart.
  }
  redirect(`/orders/${id}`);
}

export type ReorderResult = { added: number; skipped: { partName: string; reason: string }[] };

/** Puts an order's parts back in the cart at today's prices. */
export async function reorder(orderId: string): Promise<ReorderResult> {
  const id = z.uuid().parse(orderId);
  const user = await getCurrentUser();
  const items = user
    ? await db()
        .select({ item: orderItems, source: quotes.source })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .innerJoin(quotes, eq(quotes.id, orderItems.quoteId))
        .where(and(eq(orders.id, id), eq(orders.ownerId, user.id)))
        .orderBy(orderItems.partName, orderItems.id)
    : [];
  const result: ReorderResult = { added: 0, skipped: [] };
  for (const { item, source } of items) {
    const { partId, partName, configuration, quantity } = item;
    if (source === "custom" || configuration.process === "custom") {
      result.skipped.push({ partName, reason: "We priced it by hand, so ask us for a new quote." });
      continue;
    }
    const added = await addPart({ ownerId: user!.id, partId, configuration, quantity });
    if (added.ok) result.added++;
    else result.skipped.push({ partName, reason: added.issues[0].message });
  }
  if (result.added > 0) revalidatePath("/", "layout");
  return result;
}
