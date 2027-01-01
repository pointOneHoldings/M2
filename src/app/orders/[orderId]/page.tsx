import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrderItems, OrderSummaryCard, Shipments } from "@/features/orders/order-parts";
import { getOrder } from "@/features/orders/queries";
import { ReorderButton } from "@/features/orders/reorder-button";
import { STAGES, stageOf, STATUS_LABELS } from "@/features/orders/status";
import { formatDate } from "@/lib/format";
import { env } from "@/server/env";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Order", robots: { index: false } };

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[orderId]">) {
  const { orderId } = await params;
  const { token } = await searchParams;
  const found = await getOrder(
    orderId,
    await getCurrentUser(),
    typeof token === "string" ? token : undefined,
  );
  if (!found) notFound();
  const { order, items, events, shipments, isOwner } = found;
  const { status, estimatedShipDate } = order;
  const stopped = status === "cancelled" || status === "refunded";
  const waiting = status === "paid" || status === "in_production";

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Order {order.number}</h1>
        <p className="mt-1 text-muted-foreground">
          {STATUS_LABELS[status]}
          {waiting && estimatedShipDate && `. Expected to ship by ${formatDate(estimatedShipDate)}`}
        </p>
      </header>

      {status === "pending_payment" && (
        <Card>
          <CardContent>
            <p>
              We haven&apos;t received a payment for this order. If you just paid, refresh this page
              in a minute. Otherwise,{" "}
              <Link href="/cart" className="text-primary underline underline-offset-4">
                go back to your cart
              </Link>{" "}
              to check out.
            </p>
          </CardContent>
        </Card>
      )}
      {status !== "pending_payment" && !stopped && (
        <ol className="grid grid-cols-3 gap-2 text-sm" aria-label="Order progress">
          {STAGES.map((stage, index) => {
            const label = index === 0 && status === "in_review" ? "in_review" : stage;
            const reached = index <= stageOf(status);
            return (
              <li
                key={stage}
                aria-current={index === stageOf(status) ? "step" : undefined}
                className={`border-t-4 pt-2 ${reached ? "border-primary font-medium" : "text-muted-foreground"}`}
              >
                {STATUS_LABELS[label]}
              </li>
            );
          })}
        </ol>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-8">
          {shipments.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Tracking</CardTitle>
              </CardHeader>
              <CardContent>
                <Shipments shipments={shipments} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Parts</CardTitle>
            </CardHeader>
            <CardContent>
              <OrderItems items={items} />
            </CardContent>
          </Card>
          {events.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Updates</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="space-y-2 text-sm">
                  {events.map((event) => (
                    <li key={event.id} className="flex gap-4">
                      <time className="w-24 shrink-0 text-muted-foreground">
                        {formatDate(event.createdAt)}
                      </time>
                      {event.message}
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <OrderSummaryCard order={order} />
          {isOwner && status !== "pending_payment" && <ReorderButton orderId={order.id} />}
          <p className="text-sm text-muted-foreground">
            {!stopped && `We email updates and a link to this page to ${order.contactEmail}. `}
            To change or cancel an order, write to{" "}
            <a
              href={`mailto:${env().SUPPORT_EMAIL}?subject=Order%20${order.number}`}
              className="text-primary underline underline-offset-4"
            >
              {env().SUPPORT_EMAIL}
            </a>{" "}
            as soon as you can. Production starts soon after you pay, so we can&apos;t promise
            changes.
          </p>
        </div>
      </div>
    </div>
  );
}
