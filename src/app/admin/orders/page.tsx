import { Button } from "@/components/ui/button";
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
    <Button
      key={label}
      variant="outline"
      size="sm"
      aria-current={filter === current ? "page" : undefined}
      className="font-normal aria-[current]:border-primary aria-[current]:font-medium"
      render={<Link href={filter ? `/admin/orders?status=${filter}` : "/admin/orders"} />}
    >
      {label}
    </Button>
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
        <p className="text-muted-foreground">No orders here.</p>
      )}
    </>
  );
}
