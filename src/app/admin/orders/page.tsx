import type { Metadata } from "next";
import Link from "next/link";
import { OrdersTable } from "@/features/orders/orders-table";
import { beforeParam, listOrdersForAdmin } from "@/features/orders/queries";
import { STATUS_LABELS, type OrderStatus } from "@/features/orders/status";

export const metadata: Metadata = { title: "Orders" };

const FILTERS = ["in_review", "paid", "in_production", "shipped", "delivered", "refunded"] as const;

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const { status, before } = await searchParams;
  const current: OrderStatus | undefined = FILTERS.find((filter) => filter === status);
  const page = await listOrdersForAdmin(current, beforeParam(before));
  const link = (label: string, filter?: OrderStatus) => (
    <Link
      key={label}
      href={filter ? `/admin/orders?status=${filter}` : "/admin/orders"}
      aria-current={filter === current ? "page" : undefined}
      className="rounded-md border border-line px-3 py-1.5 aria-[current]:border-accent aria-[current]:font-medium"
    >
      {label}
    </Link>
  );
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
      <nav className="my-6 flex flex-wrap gap-2 text-sm" aria-label="Filter by status">
        {link("All")}
        {FILTERS.map((filter) => link(STATUS_LABELS[filter], filter))}
      </nav>
      {page.orders.length > 0 ? (
        <OrdersTable page={page} status={current} basePath="/admin/orders" showEmail />
      ) : (
        <p className="text-muted">No orders here.</p>
      )}
    </>
  );
}
