import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { AdminControls } from "@/features/orders/admin-controls";
import { OrderItems, OrderSummaryCard, Shipments } from "@/features/orders/order-parts";
import { getOrderForAdmin } from "@/features/orders/queries";
import { STATUS_LABELS } from "@/features/orders/status";
import { RemoveShipment } from "@/features/orders/remove-shipment";
import { formatDate } from "@/lib/format";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Order" };

export default async function AdminOrderPage({ params }: PageProps<"/admin/orders/[orderId]">) {
  const found = await getOrderForAdmin((await params).orderId);
  if (!found) notFound();
  const { order, items, events, shipments, job } = found;
  const jobOpen = job && !["in_review", "refunded"].includes(order.status);
  return (
    <div className="space-y-8">
      <header>
        <Link href="/admin/orders" className="text-sm text-accent underline">
          All orders
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Order {order.number}</h1>
        <p className="mt-1 text-muted">
          {STATUS_LABELS[order.status]}
          {order.estimatedShipDate &&
            ` · due to ship ${formatDate(order.estimatedShipDate)}`} ·{" "}
          <a href={`mailto:${order.contactEmail}`} className="text-accent underline">
            {order.contactEmail}
          </a>
        </p>
      </header>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-8">
          {job && (
            <Card>
              <h2 className="mb-2 font-semibold">Shop job</h2>
              <p className="text-sm">
                {job.sentAt
                  ? `Sent to ${job.sentTo} on ${formatDate(job.sentAt)}.`
                  : "Not sent to the shop."}
              </p>
              {job.error && (
                <p className="mt-1 text-sm text-danger">Last try failed: {job.error}</p>
              )}
              {jobOpen && (
                <Link
                  href={`/jobs/${job.accessToken}`}
                  className="mt-2 inline-block text-sm text-accent underline"
                >
                  Open the job sheet
                </Link>
              )}
            </Card>
          )}
          {shipments.length > 0 && (
            <Card>
              <h2 className="mb-2 font-semibold">Tracking</h2>
              <Shipments
                shipments={shipments}
                after={
                  order.status === "shipped"
                    ? (id) => <RemoveShipment orderId={order.id} shipmentId={id} />
                    : undefined
                }
              />
            </Card>
          )}
          <Card>
            <h2 className="mb-4 font-semibold">Parts</h2>
            <OrderItems items={items} />
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">History</h2>
            <ol className="space-y-2 text-sm">
              {events.map((event) => (
                <li key={event.id} className="flex gap-4">
                  <time className="w-24 shrink-0 text-muted">{formatDate(event.createdAt)}</time>
                  <span>
                    {event.message}
                    {!event.visibleToCustomer && (
                      <span className="text-muted"> (only you see this)</span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          <Card className="empty:hidden">
            <AdminControls
              orderId={order.id}
              status={order.status}
              jobSent={Boolean(job?.sentAt)}
              hasJobAddress={Boolean(env().SHOP_EMAIL)}
            />
          </Card>
          <OrderSummaryCard order={order} />
        </div>
      </div>
    </div>
  );
}
