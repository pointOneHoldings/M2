import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { addressSchema } from "@/contracts/address";
import { db, orderEvents, orderItems, orders, type Queryable } from "@/db";
import { getCart } from "@/features/cart";
import { US_STATES } from "./us-states";

export const checkoutSchema = z.object({
  contactEmail: z.email("Enter an email address like name@example.com").max(200),
  address: addressSchema.refine(({ state }) => Object.hasOwn(US_STATES, state), {
    path: ["state"],
    message: "Choose a state",
  }),
  poNumber: z.string().trim().max(50).optional(),
  shippingRateId: z.string().max(100),
  /** What the customer saw, so a price that changed meanwhile is never charged silently. */
  expectedTotalCents: z.number().int(),
});

export type CheckoutInput = z.input<typeof checkoutSchema>;
export type PlacedOrder = typeof orders.$inferSelect;

/** Copies the cart into an unpaid order. The cart stays as it is until the order is paid for. */
export async function placeOrder(
  ownerId: string,
  input: z.output<typeof checkoutSchema>,
): Promise<{ order: PlacedOrder } | { message: string }> {
  const cart = await getCart(ownerId);
  const shipping = cart.shipping.find((option) => option.rateId === input.shippingRateId);
  const totalCents = cart.subtotalCents + (shipping?.priceCents ?? 0);
  if (cart.blocker || !shipping || totalCents !== input.expectedTotalCents)
    return { message: "Your cart or our prices changed. Please check the new total." };

  return db().transaction(async (tx) => {
    // Two tabs can check out at once. Only one may have a payment page, or both could be paid.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${ownerId}))`);
    const open = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.ownerId, ownerId), eq(orders.status, "pending_payment")));
    if (open.length > 0)
      return { message: "You're checking out in another tab. Finish there, or try again here." };

    const { name, carrier, minDays, maxDays } = shipping;
    const [order] = await tx
      .insert(orders)
      .values({
        ownerId,
        contactEmail: input.contactEmail,
        shippingAddress: input.address,
        shipping: { name, carrier, minDays, maxDays },
        poNumber: input.poNumber || null,
        subtotalCents: cart.subtotalCents,
        shippingCents: shipping.priceCents,
        taxCents: 0,
        totalCents,
      })
      .returning();
    await tx.insert(orderItems).values(
      cart.lines.map(({ quote, partName, description, analysis }) => ({
        orderId: order.id,
        partId: quote.partId,
        quoteId: quote.id,
        partName,
        description,
        configuration: quote.configuration,
        analysis,
        quantity: quote.quantity,
        unitPriceCents: quote.unitPriceCents,
        totalCents: quote.totalCents,
      })),
    );
    await tx.insert(orderEvents).values({
      orderId: order.id,
      status: "pending_payment",
      message: "Checkout started",
      actorId: ownerId,
    });
    return { order };
  });
}

/** Inside a transaction, pass it: waiting for a second connection can lock up the pool. */
export const itemsOf = (orderId: string, tx: Queryable = db()) =>
  tx
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.partName, orderItems.id);
