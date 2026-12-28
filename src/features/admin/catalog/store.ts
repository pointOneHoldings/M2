/** Materials, stock and services. Callers check that the person is an admin. */
import "server-only";
import { asc, eq } from "drizzle-orm";
import {
  db,
  materials,
  serviceRates,
  services,
  sheetRates,
  sheetStock,
  tubeRates,
  tubeStock,
} from "@/db";
import { getActiveRateCard } from "@/features/pricing";

/** Every material with its stock, saying which stock has a rate in the card in force. */
export async function listMaterials() {
  const cardId = (await getActiveRateCard())?.id;
  const [materialRows, sheets, tubes, ratedSheets, ratedTubes] = await Promise.all([
    db().select().from(materials).orderBy(asc(materials.sortOrder), asc(materials.id)),
    db().select().from(sheetStock).orderBy(asc(sheetStock.thicknessIn)),
    db()
      .select()
      .from(tubeStock)
      .orderBy(
        asc(tubeStock.profile),
        asc(tubeStock.widthIn),
        asc(tubeStock.heightIn),
        asc(tubeStock.wallIn),
      ),
    cardId
      ? db()
          .select({ id: sheetRates.sheetStockId })
          .from(sheetRates)
          .where(eq(sheetRates.rateCardId, cardId))
      : [],
    cardId
      ? db()
          .select({ id: tubeRates.tubeStockId })
          .from(tubeRates)
          .where(eq(tubeRates.rateCardId, cardId))
      : [],
  ]);
  const rated = new Set([...ratedSheets, ...ratedTubes].map(({ id }) => id));
  const withRate = <T extends { id: string }>(stock: T) => ({
    ...stock,
    hasRate: rated.has(stock.id),
  });
  return materialRows.map((material) => ({
    ...material,
    sheets: sheets.filter(({ materialId }) => materialId === material.id).map(withRate),
    tubes: tubes.filter(({ materialId }) => materialId === material.id).map(withRate),
  }));
}

export type MaterialWithStock = Awaited<ReturnType<typeof listMaterials>>[number];

export async function listServices() {
  const cardId = (await getActiveRateCard())?.id;
  const [rows, rates] = await Promise.all([
    db().select().from(services).orderBy(asc(services.sortOrder), asc(services.id)),
    cardId
      ? db()
          .select({ id: serviceRates.serviceId })
          .from(serviceRates)
          .where(eq(serviceRates.rateCardId, cardId))
      : [],
  ]);
  const rated = new Set(rates.map(({ id }) => id));
  return rows.map((service) => ({ ...service, hasRate: rated.has(service.id) }));
}

export type ServiceWithRate = Awaited<ReturnType<typeof listServices>>[number];
