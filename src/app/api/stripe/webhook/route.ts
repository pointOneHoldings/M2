import type Stripe from "stripe";
import { handleStripeEvent } from "@/features/orders/payments";
import { stripe } from "@/features/orders/stripe";
import { env } from "@/server/env";

export async function POST(request: Request) {
  const api = stripe();
  if (!api) return new Response("Not found", { status: 404 });
  let event: Stripe.Event;
  try {
    event = await api.webhooks.constructEventAsync(
      await request.text(),
      request.headers.get("stripe-signature") ?? "",
      env().STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  // An error here answers 500, and Stripe sends the event again.
  await handleStripeEvent(event);
  return new Response(null, { status: 204 });
}
