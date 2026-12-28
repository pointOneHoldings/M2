import Link from "next/link";
import { formatCents, formatDate } from "@/lib/format";
import type { OrderPage } from "./queries";
import { STATUS_LABELS, type OrderStatus } from "./status";

export function OrdersTable({
  page: { orders, older },
  basePath,
  status,
  showEmail = false,
}: {
  page: OrderPage;
  basePath: "/orders" | "/admin/orders";
  /** The filter to keep on the next page. */
  status?: OrderStatus;
  showEmail?: boolean;
}) {
  return (
    <>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {orders.map((order) => (
          <li key={order.id}>
            <Link
              href={`${basePath}/${order.id}`}
              className="flex flex-wrap items-center gap-x-6 gap-y-1 p-4 text-sm hover:bg-background"
            >
              <span className="font-medium">Order {order.number}</span>
              <span>{STATUS_LABELS[order.status]}</span>
              <span className="order-last w-full truncate text-muted">
                {showEmail && `${order.contactEmail} · `}
                {order.items
                  .map((item) => `${item.quantity.toLocaleString("en-US")} × ${item.partName}`)
                  .join(", ")}
              </span>
              <span className="ml-auto text-muted">{order.paidAt && formatDate(order.paidAt)}</span>
              <span className="tabular-nums">{formatCents(order.totalCents)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {older && (
        <Link
          href={{ pathname: basePath, query: { ...(status && { status }), before: older } }}
          className="mt-4 inline-block text-sm text-accent underline"
        >
          Older orders
        </Link>
      )}
    </>
  );
}
