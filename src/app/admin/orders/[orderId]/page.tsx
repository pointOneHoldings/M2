import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminControls } from "@/features/orders/admin-controls";
import { OrderItems, OrderSummaryCard, Shipments } from "@/features/orders/order-parts";
import { getOrderForAdmin } from "@/features/orders/queries";
import { STATUS_LABELS } from "@/features/orders/status";
import { RemoveShipment, SendEmailsAgain } from "@/features/orders/small-actions";
import { formatDate } from "@/lib/format";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Order" };

export default async function AdminOrderPage({ params }: PageProps<"/admin/orders/[orderId]">) {
  const found = await getOrderForAdmin((await params).orderId);
  if (!found) notFound();
  const { order, items, events, shipments, emails } = found;
  const jobOpen = ["paid", "in_production", "shipped", "delivered"].includes(order.status);
  const jobSent = emails.some((email) => email.kind === "job");
  return (
    <div className="space-y-8">
      <header>
        <Link href="/admin/orders" className="text-sm text-primary underline underline-offset-4">
          All orders
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Order {order.number}</h1>
        <p className="mt-1 wrap-anywhere text-muted-foreground">
          {STATUS_LABELS[order.status]}
          {order.estimatedShipDate &&
            order.status !== "refunded" &&
            ` · due to ship ${formatDate(order.estimatedShipDate)}`}{" "}
          ·{" "}
          <a
            href={`mailto:${order.contactEmail}`}
            className="text-primary underline underline-offset-4"
          >
            {order.contactEmail}
          </a>
        </p>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-8">
          {emails.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Emails</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1 text-sm">
                  {emails.map((email) => (
                    <li key={email.id}>
                      {email.subject}, to {email.to}:{" "}
                      {email.sentAt ? (
                        <span className="text-muted-foreground">
                          sent {formatDate(email.sentAt)}
                        </span>
                      ) : (
                        <span className="text-destructive">
                          not sent{email.error && `. ${email.error}`}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {emails.some((email) => !email.sentAt) && <SendEmailsAgain orderId={order.id} />}
              </CardContent>
            </Card>
          )}
          {jobOpen && (
            <Card>
              <CardHeader>
                <CardTitle>Shop job</CardTitle>
              </CardHeader>
              <CardContent>
                <Link
                  href={`/jobs/${order.jobToken}`}
                  className="text-sm text-primary underline underline-offset-4"
                >
                  Open the job sheet
                </Link>
              </CardContent>
            </Card>
          )}
          {shipments.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Tracking</CardTitle>
              </CardHeader>
              <CardContent>
                <Shipments
                  shipments={shipments}
                  after={
                    order.status === "shipped"
                      ? (id) => <RemoveShipment orderId={order.id} shipmentId={id} />
                      : undefined
                  }
                />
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
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2 text-sm">
                {events.map((event) => (
                  <li key={event.id} className="flex gap-4">
                    <time className="w-24 shrink-0 text-muted-foreground">
                      {formatDate(event.createdAt)}
                    </time>
                    <span>
                      {event.message}
                      {!event.visibleToCustomer && (
                        <span className="text-muted-foreground"> (only you see this)</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
        {/* On a phone, what to do next comes before the long lists. */}
        <div className="order-first space-y-6 lg:order-none">
          <Card className="has-[[data-slot=card-content]>div:empty]:hidden">
            <CardContent>
              <AdminControls
                orderId={order.id}
                status={order.status}
                jobSent={jobSent}
                hasJobAddress={Boolean(env().SHOP_EMAIL)}
              />
            </CardContent>
          </Card>
          <OrderSummaryCard order={order} />
        </div>
      </div>
    </div>
  );
}
