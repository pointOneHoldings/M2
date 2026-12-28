import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { addressSchema } from "@/contracts/address";
import { db, orderEvents, orderItems, orders } from "@/db";
import { getCart } from "@/features/cart/queries";
import { US_STATES } from "./us-states";

export const checkoutSchema = z.object({
  contactEmail: z.email("Enter an email address like name@example.com").max(200),
  address: addressSchema.refine(({ state }) => Object.hasOwn(US_STATES, state), {
    path: ["state"],
    message: "Choose a state",
  }),
  poNumber: z.string().trim().max(50).optional(),
  shippingRateId: z.uuid(),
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
  return db().transaction(async (tx) => {
    const cart = await getCart(ownerId, tx);
    const shipping = cart.shipping.find((option) => option.rateId === input.shippingRateId);
    const totalCents = cart.subtotalCents + (shipping?.priceCents ?? 0);
    if (cart.blocker || !shipping || totalCents !== input.expectedTotalCents)
      return { message: "Your cart or our prices changed. Please check the new total." };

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
        analysis: analysis!, // A cart with an unmeasured part is blocked above.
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

export const itemsOf = (orderId: string) =>
  db().select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
