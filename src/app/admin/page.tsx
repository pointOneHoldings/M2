import { TextLink } from "@/components/text-link";
import { plural } from "@/lib/format";
import type { Metadata } from "next";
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
                  <TextLink href="/admin/orders?status=in_review">
                    {orders.toReview} to check
                  </TextLink>{" "}
                  before production
                </li>
              )}
              {orders.toSend > 0 && (
                <li>
                  <TextLink href="/admin/orders?status=paid">{orders.toSend} paid</TextLink> but not
                  in production yet
                </li>
              )}
              {orders.late > 0 && (
                <li>
                  <TextLink href="/admin/orders?status=in_production">{orders.late} late</TextLink>{" "}
                  to ship, so ask the shop
                </li>
              )}
              {orders.unsent.length > 0 && (
                <li>
                  <TextLink href={`/admin/orders/${orders.unsent[0]}`}>
                    {plural(orders.unsent.length, "order")}
                  </TextLink>{" "}
                  with an email that wasn’t sent
                </li>
              )}
            </ul>
            <TextLink href="/admin/orders" className="mt-4 inline-block text-sm">
              See all orders
            </TextLink>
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
            <TextLink href="/admin/quotes" className="text-sm">
              {waiting === 0 ? "See past quotes" : "Open the queue"}
            </TextLink>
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
            <TextLink href="/admin/rates" className="mt-4 inline-block text-sm">
              Change rates
            </TextLink>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
