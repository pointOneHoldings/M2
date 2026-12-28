/** The rate card in force and everything it offers. */
import "server-only";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  db,
  materials,
  rateCards,
  serviceRates,
  services,
  sheetRates,
  sheetStock,
  tubeRates,
  tubeStock,
  type Queryable,
} from "@/db";

/** The latest card whose time has come. Null before there are any rates. */
export async function getActiveRateCard(tx: Queryable = db()) {
  const [card] = await tx
    .select()
    .from(rateCards)
    .where(lte(rateCards.activeFrom, new Date()))
    .orderBy(desc(rateCards.activeFrom), desc(rateCards.createdAt))
    .limit(1);
  return card ?? null;
}

/** Stock and services that are switched on and have a rate, in display order. */
export async function loadCatalog(tx: Queryable = db()) {
  const card = await getActiveRateCard(tx);
  if (!card) return null;
  const [sheets, tubes, serviceOffers] = await Promise.all([
    tx
      .select({ stock: sheetStock, material: materials, rate: sheetRates })
      .from(sheetRates)
      .innerJoin(sheetStock, eq(sheetStock.id, sheetRates.sheetStockId))
      .innerJoin(materials, eq(materials.id, sheetStock.materialId))
      .where(
        and(
          eq(sheetRates.rateCardId, card.id),
          eq(sheetStock.active, true),
          eq(materials.active, true),
        ),
      )
      .orderBy(asc(materials.sortOrder), asc(materials.id), asc(sheetStock.thicknessIn)),
    tx
      .select({ stock: tubeStock, material: materials, rate: tubeRates })
      .from(tubeRates)
      .innerJoin(tubeStock, eq(tubeStock.id, tubeRates.tubeStockId))
      .innerJoin(materials, eq(materials.id, tubeStock.materialId))
      .where(
        and(
          eq(tubeRates.rateCardId, card.id),
          eq(tubeStock.active, true),
          eq(materials.active, true),
        ),
      )
      .orderBy(
        asc(materials.sortOrder),
        asc(materials.id),
        asc(tubeStock.profile),
        asc(tubeStock.widthIn),
        asc(tubeStock.heightIn),
        asc(tubeStock.wallIn),
      ),
    tx
      .select({ service: services, rate: serviceRates })
      .from(serviceRates)
      .innerJoin(services, eq(services.id, serviceRates.serviceId))
      .where(and(eq(serviceRates.rateCardId, card.id), eq(services.active, true)))
      .orderBy(asc(services.sortOrder), asc(services.id)),
  ]);
  return {
    card,
    sheets: sheets.map((offer) => ({ process: "sheet" as const, ...offer })),
    tubes: tubes.map((offer) => ({ process: "tube" as const, ...offer })),
    services: serviceOffers,
  };
}

export type Catalog = NonNullable<Awaited<ReturnType<typeof loadCatalog>>>;
export type SheetOffer = Catalog["sheets"][number];
export type TubeOffer = Catalog["tubes"][number];
export type StockOffer = SheetOffer | TubeOffer;
export type ServiceOffer = Catalog["services"][number];
