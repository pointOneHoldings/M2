/** Reading and saving rate cards. Callers check that the person is an admin. */
import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import {
  db,
  materials,
  rateCards,
  serviceRates,
  services,
  sheetRates,
  sheetStock,
  shippingRates,
  tubeRates,
  tubeStock,
  user,
  type Queryable,
} from "@/db";
import { getActiveRateCard } from "@/features/pricing";
import { show } from "../numbers";
import type { ParsedRates, RateDraft } from "./draft";
import { SERVICE_FIELDS, SHEET_FIELDS, TUBE_FIELDS, type FieldSet } from "./fields";

export type EditorRow = { id: string; group: string; label: string };
export type EditorData = {
  draft: RateDraft;
  sheets: EditorRow[];
  tubes: EditorRow[];
  services: EditorRow[];
};

function draftRow<F extends FieldSet>(
  fields: F,
  rate: Partial<Record<keyof F, number | null>> | null,
) {
  const values = Object.fromEntries(
    Object.keys(fields).map((name) => [name, show(rate?.[name] ?? null)]),
  );
  return { offered: rate !== null, values };
}

/** The editor filled in from a card, or empty. Lists everything that is switched on. */
export async function getEditorData(cardId: string | null): Promise<EditorData | null> {
  const [card] = cardId
    ? await db().select().from(rateCards).where(eq(rateCards.id, cardId))
    : [undefined];
  if (cardId && !card) return null;
  // Matches nothing when there is no card, so every row comes back without a rate.
  const id = cardId ?? "00000000-0000-0000-0000-000000000000";

  const [sheets, tubes, serviceRows, shipping] = await Promise.all([
    db()
      .select({ stock: sheetStock, material: materials, rate: sheetRates })
      .from(sheetStock)
      .innerJoin(materials, eq(materials.id, sheetStock.materialId))
      .leftJoin(
        sheetRates,
        sql`${sheetRates.sheetStockId} = ${sheetStock.id} and ${sheetRates.rateCardId} = ${id}`,
      )
      .where(sql`${sheetStock.active} and ${materials.active}`)
      .orderBy(asc(materials.sortOrder), asc(materials.id), asc(sheetStock.thicknessIn)),
    db()
      .select({ stock: tubeStock, material: materials, rate: tubeRates })
      .from(tubeStock)
      .innerJoin(materials, eq(materials.id, tubeStock.materialId))
      .leftJoin(
        tubeRates,
        sql`${tubeRates.tubeStockId} = ${tubeStock.id} and ${tubeRates.rateCardId} = ${id}`,
      )
      .where(sql`${tubeStock.active} and ${materials.active}`)
      .orderBy(
        asc(materials.sortOrder),
        asc(materials.id),
        asc(tubeStock.profile),
        asc(tubeStock.widthIn),
        asc(tubeStock.heightIn),
        asc(tubeStock.wallIn),
      ),
    db()
      .select({ service: services, rate: serviceRates })
      .from(services)
      .leftJoin(
        serviceRates,
        sql`${serviceRates.serviceId} = ${services.id} and ${serviceRates.rateCardId} = ${id}`,
      )
      .where(eq(services.active, true))
      .orderBy(asc(services.sortOrder), asc(services.id)),
    db()
      .select()
      .from(shippingRates)
      .where(eq(shippingRates.rateCardId, id))
      .orderBy(asc(shippingRates.sortOrder), asc(shippingRates.id)),
  ]);

  const stockRow = ({
    stock,
    material,
  }: {
    stock: { id: string; label: string };
    material: { name: string; grade: string };
  }) => ({ id: stock.id, group: `${material.name} ${material.grade}`, label: stock.label });

  return {
    sheets: sheets.map(stockRow),
    tubes: tubes.map(stockRow),
    services: serviceRows.map(({ service }) => ({
      id: service.id,
      group: "Services and finishes",
      label: service.name,
    })),
    draft: {
      note: "",
      margin: show(card ? card.margin * 100 : null),
      waste: show(card ? (card.wasteFactor - 1) * 100 : null),
      minOrder: show(card ? card.minOrderCents / 100 : null),
      reviewOrder: show(
        card && card.reviewOrderCents !== null ? card.reviewOrderCents / 100 : null,
      ),
      productionDays: show(card?.productionDays ?? null),
      quoteValidDays: show(card?.quoteValidDays ?? 30),
      discounts: (card?.quantityDiscounts ?? []).map(({ minQuantity, discount }) => ({
        minQuantity: show(minQuantity),
        discount: show(discount * 100),
      })),
      sheets: Object.fromEntries(
        sheets.map(({ stock, rate }) => [
          stock.id,
          // Bend setup is stored as 0 for sheet that isn't bent, but means nothing there.
          draftRow(SHEET_FIELDS, rate?.bendEach === null ? { ...rate, bendSetup: null } : rate),
        ]),
      ),
      tubes: Object.fromEntries(
        tubes.map(({ stock, rate }) => [stock.id, draftRow(TUBE_FIELDS, rate)]),
      ),
      services: Object.fromEntries(
        serviceRows.map(({ service, rate }) => [service.id, draftRow(SERVICE_FIELDS, rate)]),
      ),
      shipping: shipping.map((method) => ({
        name: method.name,
        carrier: method.carrier,
        base: show(method.baseCents / 100),
        perLb: show(method.perLbCents / 100),
        minDays: show(method.minDays),
        maxDays: show(method.maxDays),
        maxWeightLb: show(method.maxWeightLb),
        maxLengthIn: show(method.maxLengthIn),
        maxLengthPlusGirthIn: show(method.maxLengthPlusGirthIn),
      })),
    },
  };
}

export const listRateCards = () =>
  db()
    .select({
      id: rateCards.id,
      note: rateCards.note,
      margin: rateCards.margin,
      activeFrom: rateCards.activeFrom,
      createdAt: rateCards.createdAt,
      author: user.name,
    })
    .from(rateCards)
    .leftJoin(user, eq(user.id, rateCards.createdBy))
    .orderBy(desc(rateCards.activeFrom), desc(rateCards.createdAt))
    .limit(50);

const offered = <T>(rows: Record<string, T | null>) =>
  Object.entries(rows).flatMap(([id, row]) => (row === null ? [] : [[id, row] as const]));

/**
 * Makes a new card and puts it in force. Refuses when the card in force isn't the one the
 * person was looking at, so two people can't undo each other's changes without knowing.
 */
export async function saveRateCard(
  rates: ParsedRates,
  { activeCardId, adminId }: { activeCardId: string | null; adminId: string },
): Promise<{ cardId: string } | { conflict: true }> {
  return db().transaction(async (tx) => {
    // One save at a time. Reading prices isn't held up.
    await tx.execute(sql`lock table ${rateCards} in share row exclusive mode`);
    const active = await getActiveRateCard(tx);
    if ((active?.id ?? null) !== activeCardId) return { conflict: true as const };

    const [card] = await tx
      .insert(rateCards)
      .values({
        note: rates.note,
        activeFrom: new Date(),
        margin: rates.margin,
        wasteFactor: 1 + rates.waste,
        minOrderCents: rates.minOrder,
        reviewOrderCents: rates.reviewOrder,
        quantityDiscounts: rates.discounts.toSorted((a, b) => a.minQuantity - b.minQuantity),
        productionDays: rates.productionDays,
        quoteValidDays: rates.quoteValidDays,
        createdBy: adminId,
      })
      .returning({ id: rateCards.id });
    const rateCardId = card.id;

    const previous = active
      ? await ratesOf(active.id, tx)
      : { sheets: [], tubes: [], services: [] };
    const sheets = [
      ...offered(rates.sheets).map(([sheetStockId, row]) => ({
        ...row,
        bendSetup: row.bendSetup ?? 0,
        sheetStockId,
        rateCardId,
      })),
      ...carryOver(previous.sheets, (row) => row.sheetStockId, rates.sheets, rateCardId),
    ];
    const tubes = [
      ...offered(rates.tubes).map(([tubeStockId, row]) => ({ ...row, tubeStockId, rateCardId })),
      ...carryOver(previous.tubes, (row) => row.tubeStockId, rates.tubes, rateCardId),
    ];
    const serviceRows = [
      ...offered(rates.services).map(([serviceId, row]) => ({ ...row, serviceId, rateCardId })),
      ...carryOver(previous.services, (row) => row.serviceId, rates.services, rateCardId),
    ];
    if (sheets.length > 0) await tx.insert(sheetRates).values(sheets);
    if (tubes.length > 0) await tx.insert(tubeRates).values(tubes);
    if (serviceRows.length > 0) await tx.insert(serviceRates).values(serviceRows);
    if (rates.shipping.length > 0) {
      await tx.insert(shippingRates).values(
        rates.shipping.map(({ base, perLb, ...method }, sortOrder) => ({
          ...method,
          baseCents: base,
          perLbCents: perLb,
          sortOrder,
          rateCardId,
        })),
      );
    }
    return { cardId: rateCardId };
  });
}

async function ratesOf(cardId: string, tx: Queryable) {
  return {
    sheets: await tx.select().from(sheetRates).where(eq(sheetRates.rateCardId, cardId)),
    tubes: await tx.select().from(tubeRates).where(eq(tubeRates.rateCardId, cardId)),
    services: await tx.select().from(serviceRates).where(eq(serviceRates.rateCardId, cardId)),
  };
}

/** Rates for anything the editor didn't show, because it's switched off, come along unchanged. */
const carryOver = <T extends { rateCardId: string }>(
  previous: T[],
  idOf: (row: T) => string,
  edited: Record<string, unknown>,
  rateCardId: string,
) =>
  previous
    .filter((row) => !Object.hasOwn(edited, idOf(row)))
    .map((row) => ({ ...row, rateCardId }));
