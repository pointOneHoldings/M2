/** Stands in for Stripe's payment page until there's a Stripe account. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle render={<h1 />}>Test payment</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground">
          No card is charged. This page stands in for the real payment page while the store is being
          built.
        </p>
        <p className="text-lg font-semibold tabular-nums">{formatCents(order.totalCents)}</p>
        <form action={payWithTestCard.bind(null, order.id)}>
          <Button type="submit" className="w-full">
            Pay with a test card
          </Button>
        </form>
        <Button variant="outline" className="w-full" render={<Link href="/cart" />}>
          Back to cart
        </Button>
      </CardContent>
    </Card>
  );
}
