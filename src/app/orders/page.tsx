import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { OrdersTable } from "@/features/orders/orders-table";
import { listOrders } from "@/features/orders/queries";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage() {
  const user = await getCurrentUser();
  const orders = user ? await listOrders(user.id) : [];
  // Guests keep seeing what they ordered in this browser. Everyone else needs an account.
  if (orders.length === 0 && (!user || user.isGuest)) redirect("/sign-in?next=/orders");
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Orders</h1>
      {orders.length > 0 ? (
        <OrdersTable orders={orders} basePath="/orders" />
      ) : (
        <p className="text-muted">
          You haven&apos;t ordered anything yet.{" "}
          <Link href="/" className="text-accent underline">
            Upload a part
          </Link>
        </p>
      )}
    </>
  );
}
