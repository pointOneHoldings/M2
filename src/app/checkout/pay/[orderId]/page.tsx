/** Stands in for Stripe's payment page until there's a Stripe account. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button, buttonClass, Card } from "@/components/ui";
import { payWithTestCard } from "@/features/orders/actions";
import { getOrder } from "@/features/orders/queries";
import { stripe } from "@/features/orders/stripe";
import { formatCents } from "@/lib/format";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Test payment" };

export default async function TestPaymentPage({ params }: PageProps<"/checkout/pay/[orderId]">) {
  const { orderId } = await params;
  const found = await getOrder(orderId, await getCurrentUser());
  if (!found || stripe()) notFound();
  const { order } = found;
  if (order.status !== "pending_payment") redirect(`/orders/${order.id}`);
  return (
    <Card className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Test payment</h1>
      <p className="text-muted">
        No card is charged. This page stands in for the real payment page while the store is being
        built.
      </p>
      <p className="text-lg font-semibold tabular-nums">{formatCents(order.totalCents)}</p>
      <form action={payWithTestCard.bind(null, order.id)}>
        <Button type="submit" className="w-full">
          Pay with a test card
        </Button>
      </form>
      <Link href="/cart" className={`${buttonClass("secondary")} w-full`}>
        Back to cart
      </Link>
    </Card>
  );
}
