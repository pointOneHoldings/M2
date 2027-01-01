import { TextLink } from "@/components/text-link";
import { Item, ItemGroup } from "@/components/ui/item";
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
      <ItemGroup>
        {orders.map((order) => (
          <li key={order.id}>
            <Item render={<Link href={`${basePath}/${order.id}`} />} className="gap-x-6">
              <span className="font-medium">Order {order.number}</span>
              <span>{STATUS_LABELS[order.status]}</span>
              <span className="order-last w-full truncate text-muted-foreground">
                {showEmail && `${order.contactEmail} · `}
                {order.items
                  .map((item) => `${item.quantity.toLocaleString("en-US")} × ${item.partName}`)
                  .join(", ")}
              </span>
              <span className="ml-auto text-muted-foreground">
                {order.paidAt && formatDate(order.paidAt)}
              </span>
              <span className="tabular-nums">{formatCents(order.totalCents)}</span>
            </Item>
          </li>
        ))}
      </ItemGroup>
      {older && (
        <TextLink
          href={{ pathname: basePath, query: { ...(status && { status }), before: older } }}
          className="mt-4 inline-block text-sm"
        >
          Older orders
        </TextLink>
      )}
    </>
  );
}
