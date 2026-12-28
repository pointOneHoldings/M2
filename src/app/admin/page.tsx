import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { listMaterials, listServices } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { day, show } from "@/features/admin/numbers";
import { countOpenRequests } from "@/features/custom-quotes/store";
import { getActiveRateCard } from "@/features/pricing";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  await requireAdmin();
  const [card, waiting, materials, services] = await Promise.all([
    getActiveRateCard(),
    countOpenRequests(),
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
          <h2 className="text-lg font-semibold">Custom quotes</h2>
          <p className="mt-2 text-muted">
            {waiting === 0
              ? "Nothing is waiting for a price."
              : `${waiting} ${waiting === 1 ? "request is" : "requests are"} waiting for a price.`}
          </p>
          <Link href="/admin/quotes" className="mt-4 inline-block text-sm text-accent underline">
            {waiting === 0 ? "See past quotes" : "Open the queue"}
          </Link>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold">Rates</h2>
          {card ? (
            <p className="mt-2 text-muted">
              {card.note || "Untitled"}, in use since {day(card.activeFrom ?? card.createdAt)}, with
              a {show(card.margin * 100)}% margin.
            </p>
          ) : (
            <p className="mt-2 text-muted">There are no rates yet, so nothing can be priced.</p>
          )}
          {card?.placeholder && (
            <p className="mt-2 text-sm text-danger">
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
          <Link href="/admin/rates" className="mt-4 inline-block text-sm text-accent underline">
            Change rates
          </Link>
        </Card>
      </div>
    </>
  );
}
