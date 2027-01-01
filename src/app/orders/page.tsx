import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { OrdersTable } from "@/features/orders/orders-table";
import { beforeParam, listOrders } from "@/features/orders/queries";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  const user = await getCurrentUser();
  const before = beforeParam((await searchParams).before);
  const page = user && (await listOrders(user.id, before));
  const empty = !page || page.orders.length === 0;
  // Guests keep seeing what they ordered in this browser. Everyone else needs an account.
  if (empty && (!user || user.isGuest)) redirect("/sign-in?next=/orders");
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Orders</h1>
      {!empty ? (
        <OrdersTable page={page} basePath="/orders" />
      ) : (
        <p className="text-muted-foreground">
          You haven&apos;t ordered anything yet.{" "}
          <Link href="/" className="text-primary underline underline-offset-4">
            Upload a part
          </Link>
        </p>
      )}
    </>
  );
}
