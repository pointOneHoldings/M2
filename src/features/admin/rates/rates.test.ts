import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { db, rateCards, sheetRates, sheetStock, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { getActiveRateCard } from "@/features/pricing";
import { emptyDatabase } from "../../../../tests/empty-database";
import { draftErrors, rateDraftSchema, type RateDraft } from "./draft";
import { getEditorData, saveRateCard } from "./store";

let cardId: string;
let draft: RateDraft;

beforeEach(async () => {
  await emptyDatabase();
  await seedCatalog(db());
  await db().insert(user).values({ id: "admin", name: "Admin", email: "admin@example.com" });
  cardId = (await getActiveRateCard())!.id;
  draft = (await getEditorData(cardId))!.draft;
});
afterAll(emptyDatabase);

const save = (activeCardId: string | null = cardId) =>
  saveRateCard(rateDraftSchema.parse(draft), { activeCardId, adminId: "admin" });
const errorsOf = (input: RateDraft) => {
  const parsed = rateDraftSchema.safeParse(input);
  return parsed.success ? {} : draftErrors(parsed.error);
};

test("saving without changes makes an identical card, and keeps the old one", async () => {
  const before = (await getEditorData(cardId))!.draft;
  const result = await save();
  if (!("cardId" in result)) throw new Error("Expected a card");
  expect((await getActiveRateCard())!.id).toBe(result.cardId);
  expect((await getEditorData(result.cardId))!.draft).toEqual(before);
  expect((await getEditorData(cardId))!.draft).toEqual(before);
});

test("two people can't overwrite each other", async () => {
  expect(await save()).toHaveProperty("cardId");
  expect(await save()).toEqual({ conflict: true });
});

test("rates of switched-off stock survive a save, and unticked stock loses its rate", async () => {
  const [hidden, dropped] = await db().select().from(sheetStock);
  await db().update(sheetStock).set({ active: false }).where(eq(sheetStock.id, hidden.id));
  draft = (await getEditorData(cardId))!.draft;
  expect(draft.sheets).not.toHaveProperty(hidden.id);
  draft.sheets[dropped.id] = { offered: false };
  const result = await save();
  if (!("cardId" in result)) throw new Error("Expected a card");
  const rates = await db()
    .select()
    .from(sheetRates)
    .where(eq(sheetRates.rateCardId, result.cardId));
  const ids = rates.map(({ sheetStockId }) => sheetStockId);
  expect(ids).toContain(hidden.id);
  expect(ids).not.toContain(dropped.id);
});

test("the first rates can be saved with no card in force", async () => {
  await db().delete(rateCards);
  const filled = draft;
  draft = (await getEditorData(null))!.draft;
  expect(Object.values(draft.sheets).every(({ offered }) => !offered)).toBe(true);
  draft = { ...filled, discounts: [{ minQuantity: "1,000", discount: "5%" }] };
  expect(await save(null)).toHaveProperty("cardId");
  expect((await getActiveRateCard())!.quantityDiscounts).toEqual([
    { minQuantity: 1000, discount: 0.05 },
  ]);
});

test("mistakes are named where they were made", () => {
  const [id, row] = Object.entries(draft.sheets)[0];
  if (!row.offered) throw new Error("Expected a rate");
  const withRow = (values: Record<string, string>) =>
    errorsOf({
      ...draft,
      sheets: { [id]: { offered: true, values: { ...row.values, ...values } } },
    });
  expect(errorsOf(draft)).toEqual({});
  expect(errorsOf({ ...draft, margin: "100" })).toHaveProperty("margin");
  expect(errorsOf({ ...draft, minOrder: "" })).toHaveProperty("minOrder");
  for (const typo of ["1,5", "-1", "abc", "1e3", ".", "NaN", "Infinity", ""]) {
    expect(withRow({ setup: typo })).toHaveProperty([`sheets.${id}.values.setup`]);
  }
  expect(withRow({ maxWidthIn: "200" })).toHaveProperty([`sheets.${id}.values.maxLengthIn`]);
  expect(withRow({ bendEach: "", bendSetup: "10" })).toHaveProperty([
    `sheets.${id}.values.bendEach`,
  ]);
  expect(withRow({ bendEach: "", bendSetup: "", maxBendLengthIn: "" })).toEqual({});
});

test("a discount can't sell below cost", () => {
  const discounts = (...values: [string, string][]) =>
    errorsOf({
      ...draft,
      margin: "30",
      discounts: values.map(([minQuantity, discount]) => ({ minQuantity, discount })),
    });
  expect(discounts(["10", "5"], ["100", "30"])).toEqual({});
  expect(discounts(["10", "31"])).toHaveProperty(["discounts.0.discount"]);
  expect(discounts(["10", "5"], ["10", "6"])).toHaveProperty(["discounts.1.minQuantity"]);
});
