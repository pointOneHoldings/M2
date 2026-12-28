/** Everything that talks to Stripe. `PAYMENT_DRIVER=local` replaces it with a pretend page. */
import "server-only";
import Stripe from "stripe";
import { z } from "zod";
import type { orderItems } from "@/db";
import { env } from "@/server/env";
import type { PlacedOrder } from "./place-order";
import { shippingName } from "./status";

let client: Stripe | undefined;
/** Null when payments are pretend. */
export function stripe() {
  if (env().PAYMENT_DRIVER !== "stripe") return null;
  return (client ??= new Stripe(env().STRIPE_SECRET_KEY!, { timeout: 20_000 }));
}

const TANGIBLE_GOODS = "txcd_99999999";
const SHIPPING = "txcd_92010001";

type Item = Pick<
  typeof orderItems.$inferSelect,
  "partName" | "description" | "quantity" | "unitPriceCents"
>;

export function checkoutSessionParams(
  order: PlacedOrder,
  items: Item[],
  customer: string,
): Stripe.Checkout.SessionCreateParams {
  const { APP_URL, STRIPE_TAX } = env();
  const line = (
    name: string,
    description: string,
    unitCents: number,
    quantity: number,
    taxCode: string,
  ) => ({
    quantity,
    price_data: {
      currency: "usd",
      unit_amount: unitCents,
      tax_behavior: "exclusive" as const,
      product_data: { name, description, tax_code: taxCode },
    },
  });
  return {
    mode: "payment",
    customer,
    client_reference_id: order.id,
    // Cards settle at once. Slower methods would need an order that waits for its money.
    allowed_payment_method_types: ["card"],
    adaptive_pricing: { enabled: false },
    // Uses the customer's shipping address, which is set before this.
    automatic_tax: { enabled: STRIPE_TAX === "on" },
    line_items: [
      ...items.map((item) =>
        line(
          item.partName,
          item.description.replaceAll("\n", ", "),
          item.unitPriceCents,
          item.quantity,
          TANGIBLE_GOODS,
        ),
      ),
      line(shippingName(order.shipping), "Shipping", order.shippingCents, 1, SHIPPING),
    ],
    // The metadata is copied to the charge, so a refund can be matched to its order.
    payment_intent_data: {
      description: `Order ${order.number}`,
      metadata: { order_id: order.id },
    },
    success_url: `${APP_URL}/api/checkout/return?order=${order.id}`,
    cancel_url: `${APP_URL}/cart`,
  };
}

export async function createCheckoutSession(api: Stripe, order: PlacedOrder, items: Item[]) {
  const { name, phone, line1, line2, city, state, postalCode, country } = order.shippingAddress;
  // Keys tied to the order, so a retry can't make a second one.
  const customer = await api.customers.create(
    {
      name,
      email: order.contactEmail,
      shipping: {
        name,
        phone: phone || undefined,
        address: {
          line1,
          line2: line2 || undefined,
          city,
          state,
          postal_code: postalCode,
          country,
        },
      },
    },
    { idempotencyKey: `customer-${order.id}` },
  );
  return api.checkout.sessions.create(checkoutSessionParams(order, items, customer.id), {
    idempotencyKey: `checkout-${order.id}`,
  });
}

/** Stripe's short name for what went wrong, such as `charge_already_refunded`. */
export const stripeErrorCode = (error: unknown) =>
  error instanceof Stripe.errors.StripeError ? error.code : undefined;

/** The Stripe account may be used for other things, so a session can be someone else's. */
export const orderIdOf = (session: Stripe.Checkout.Session) =>
  z.uuid().safeParse(session.client_reference_id).data ?? null;

/** What a finished session says was paid, or null if it wasn't. */
export function paymentIn(session: Stripe.Checkout.Session) {
  const orderId = orderIdOf(session);
  if (session.payment_status !== "paid" || !orderId) return null;
  const { payment_intent: intent } = session;
  return {
    orderId,
    paymentIntentId: typeof intent === "string" ? intent : (intent?.id ?? null),
    paidCents: session.amount_total ?? 0,
    taxCents: session.total_details?.amount_tax ?? 0,
  };
}
export type Payment = NonNullable<ReturnType<typeof paymentIn>>;
