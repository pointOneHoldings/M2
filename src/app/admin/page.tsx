import type { Metadata } from "next";
import { desc, lte } from "drizzle-orm";
import { Card } from "@/components/ui";
import { db, rateCards } from "@/db";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  await requireAdmin();
  const [card] = await db()
    .select()
    .from(rateCards)
    .where(lte(rateCards.activeFrom, new Date()))
    .orderBy(desc(rateCards.activeFrom))
    .limit(1);
  return (
    <Card>
      <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
      <p className="mt-3 text-muted">
        {card
          ? `Rates in use: ${card.note || "Untitled"}, with a ${Math.round(card.margin * 100)}% margin.`
          : "There are no rates yet, so nothing can be priced."}
      </p>
    </Card>
  );
}
