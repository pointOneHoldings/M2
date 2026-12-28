import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import { Badge, Notice, PageTitle } from "@/features/admin/fields";
import { day, show } from "@/features/admin/numbers";
import { RatesEditor } from "@/features/admin/rates/rates-editor";
import { getEditorData, listRateCards } from "@/features/admin/rates/store";
import { getActiveRateCard } from "@/features/pricing";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Rates" };

export default async function RatesPage({ searchParams }: PageProps<"/admin/rates">) {
  await requireAdmin();
  const { from, saved } = await searchParams;
  const active = await getActiveRateCard();
  const chosen = from === undefined ? null : z.uuid().safeParse(from);
  if (chosen && !chosen.success) notFound();
  const cardId = chosen?.data ?? active?.id ?? null;
  const [data, history] = await Promise.all([getEditorData(cardId), listRateCards()]);
  if (!data) notFound();
  const older = cardId !== (active?.id ?? null) && history.find((card) => card.id === cardId);

  return (
    <>
      <PageTitle title="Rates" />
      <div className="space-y-6">
        {saved && !from && <Notice>Saved. New prices use these rates from now on.</Notice>}
        {older && (
          <Notice>
            These are older rates: {older.note || "Untitled"}. Save to use them again, or{" "}
            <Link href="/admin/rates" className="text-accent underline">
              go back to the rates in use
            </Link>
            .
          </Notice>
        )}
        {/* The key starts the editor afresh when the card changes, as after saving. */}
        <RatesEditor key={cardId} data={data} activeCardId={active?.id ?? null} />
        <Card>
          <h2 className="mb-4 text-lg font-semibold">History</h2>
          <ul className="divide-y divide-line text-sm">
            {history.map((card) => (
              <li key={card.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <span className="w-28 text-muted">{day(card.activeFrom ?? card.createdAt)}</span>
                <span className="flex-1 font-medium">{card.note || "Untitled"}</span>
                <span className="text-muted">{show(card.margin * 100)}% margin</span>
                {card.author && <span className="text-muted">{card.author}</span>}
                {card.id === active?.id ? (
                  <Badge>In use</Badge>
                ) : (
                  <Link href={`/admin/rates?from=${card.id}`} className="text-accent underline">
                    View or reuse
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
