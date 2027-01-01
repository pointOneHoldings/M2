import { plural } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listMaterials, listServices } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { day, show } from "@/features/admin/numbers";
import { countOpenRequests } from "@/features/custom-quotes/store";
import { countWaitingOrders } from "@/features/orders/queries";
import { getActiveRateCard } from "@/features/pricing";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  await requireAdmin();
  const [card, waiting, orders, materials, services] = await Promise.all([
    getActiveRateCard(),
    countOpenRequests(),
    countWaitingOrders(),
    listMaterials(),
    listServices(),
  ]);
  const unrated = [
    ...materials
      .filter(({ active }) => active)
      .flatMap(({ sheets, tubes }) => [...sheets, ...tubes]),
    ...services,
  ].filter(({ active, hasRate }) => active && !hasRate).length;
  return (
    <>
      <PageTitle title="Admin" />
      <div className="grid gap-6 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Orders</CardTitle>
          </CardHeader>
          <CardContent>
            {orders.toReview + orders.toSend + orders.late + orders.unsent.length === 0 && (
              <p className="text-muted-foreground">Nothing is waiting for you.</p>
            )}
            <ul className="space-y-1">
              {orders.toReview > 0 && (
                <li>
                  <Link
                    href="/admin/orders?status=in_review"
                    className="text-primary underline underline-offset-4"
                  >
                    {orders.toReview} to check
                  </Link>{" "}
                  before production
                </li>
              )}
              {orders.toSend > 0 && (
                <li>
                  <Link
                    href="/admin/orders?status=paid"
                    className="text-primary underline underline-offset-4"
                  >
                    {orders.toSend} paid
                  </Link>{" "}
                  but not in production yet
                </li>
              )}
              {orders.late > 0 && (
                <li>
                  <Link
                    href="/admin/orders?status=in_production"
                    className="text-primary underline underline-offset-4"
                  >
                    {orders.late} late
                  </Link>{" "}
                  to ship, so ask the shop
                </li>
              )}
              {orders.unsent.length > 0 && (
                <li>
                  <Link
                    href={`/admin/orders/${orders.unsent[0]}`}
                    className="text-primary underline underline-offset-4"
                  >
                    {plural(orders.unsent.length, "order")}
                  </Link>{" "}
                  with an email that wasn’t sent
                </li>
              )}
            </ul>
            <Link
              href="/admin/orders"
              className="mt-4 inline-block text-sm text-primary underline underline-offset-4"
            >
              See all orders
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Custom quotes</CardTitle>
            <CardDescription>
              {waiting === 0
                ? "Nothing is waiting for a price."
                : `${waiting} ${waiting === 1 ? "request is" : "requests are"} waiting for a price.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href="/admin/quotes"
              className="text-sm text-primary underline underline-offset-4"
            >
              {waiting === 0 ? "See past quotes" : "Open the queue"}
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Rates</CardTitle>
          </CardHeader>
          <CardContent>
            {card ? (
              <p className="text-muted-foreground">
                {card.note || "Untitled"}, in use since {day(card.activeFrom ?? card.createdAt)},
                with a {show(card.margin * 100)}% margin.
              </p>
            ) : (
              <p className="text-muted-foreground">
                There are no rates yet, so nothing can be priced.
              </p>
            )}
            {card?.placeholder && (
              <p className="mt-2 text-sm text-destructive">
                Some of these rates are placeholders, so the live site sends every part to a custom
                quote. Replace them, then clear the placeholder box on the rates page.
              </p>
            )}
            {unrated > 0 && (
              <p className="mt-2 text-sm">
                {unrated} {unrated === 1 ? "item" : "items"} in the catalog without a rate, so
                customers can’t choose {unrated === 1 ? "it" : "them"}.
              </p>
            )}
            <Link
              href="/admin/rates"
              className="mt-4 inline-block text-sm text-primary underline underline-offset-4"
            >
              Change rates
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
