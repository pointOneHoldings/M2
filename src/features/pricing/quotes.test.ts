import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { partAnalysisSchema } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import {
  db,
  files,
  parts,
  quoteCosts,
  quotes,
  rateCards,
  sheetRates,
  sheetStock,
  user,
} from "@/db";
import { seedCatalog } from "@/db/seed";
import { env } from "@/server/env";
import flat from "../../../contracts/cad-reader/examples/response.flat-dxf.json";
import { emptyDatabase } from "../../../tests/empty-database";
import { getPartOptions, priceConfiguration, saveQuote } from ".";

const ownerId = "owner";
const measuredAt = new Date("2026-01-02T03:04:05.678Z");
let partId: string;
let unmeasuredId: string;
let configuration: PartConfiguration;
let pending: ReturnType<typeof saveQuote>;

beforeAll(async () => {
  await emptyDatabase();
  await seedCatalog(db());
  await db().insert(user).values({ id: ownerId, name: "Owner", email: "owner@example.com" });
  const addPart = async (values: Partial<typeof parts.$inferInsert>) => {
    const [file] = await db()
      .insert(files)
      .values({
        ownerId,
        name: "plate.dxf",
        purpose: "cad",
        storageKey: crypto.randomUUID(),
        contentType: "x/y",
      })
      .returning();
    const [part] = await db()
      .insert(parts)
      .values({ ownerId, name: "plate", format: "dxf", sourceFileId: file.id, ...values })
      .returning();
    return part.id;
  };
  partId = await addPart({
    status: "ready",
    analysis: partAnalysisSchema.parse(flat.analysis),
    analyzedAt: measuredAt,
  });
  unmeasuredId = await addPart({ status: "analyzing" });
  const [stock] = await db().select().from(sheetStock).where(eq(sheetStock.thicknessIn, 0.25));
  configuration = { process: "sheet", sheetStockId: stock.id, bends: null, services: [] };
});
afterAll(emptyDatabase);

test("shows a price without costs, and saves the same one", async () => {
  const input = { partId, ownerId, configuration, quantity: 10 };
  const price = await priceConfiguration(input);
  if (price.status !== "priced") throw new Error("Expected a price");
  expect(Object.keys(price).sort()).toEqual([
    "breaks",
    "productionDays",
    "quantity",
    "status",
    "totalCents",
    "unitPriceCents",
    "unitSizeIn",
    "unitWeightLb",
  ]);

  const saved = await saveQuote(input);
  if (!("quote" in saved)) throw new Error("Expected a quote");
  expect(saved.quote.unitPriceCents).toBe(price.unitPriceCents);
  expect(JSON.stringify(saved.quote)).not.toMatch(/margin|unitCost/);
  const [row] = await db().select().from(quotes).where(eq(quotes.id, saved.quote.id));
  expect(row.analysis).toEqual(partAnalysisSchema.parse(flat.analysis));
  const [costs] = await db().select().from(quoteCosts).where(eq(quoteCosts.quoteId, row.id));
  expect(costs.breakdown.margin).toBe(0.3);
  expect(row.rateCardId).not.toBeNull();
});

test("only the owner's measured parts are priced", async () => {
  const stranger = { partId, ownerId: "stranger", configuration, quantity: 1 };
  expect(await priceConfiguration(stranger)).toMatchObject({ status: "unavailable" });
  expect(await saveQuote(stranger)).toHaveProperty("issues");
  expect(await getPartOptions(stranger)).toBeNull();
  const unmeasured = await priceConfiguration({
    partId: unmeasuredId,
    ownerId,
    configuration,
    quantity: 1,
  });
  expect(unmeasured).toMatchObject({ issues: [{ code: "not_analyzed" }] });
});

test("a live site never sells at placeholder rates", async () => {
  const input = { partId, ownerId, configuration, quantity: 1 };
  const local = { ...env() };
  Object.assign(env(), { NODE_ENV: "production", ALLOW_STAND_INS: false });
  try {
    const refused = [{ code: "not_offered", resolution: "custom_quote" }];
    expect(await priceConfiguration(input)).toMatchObject({ issues: refused });
    expect(await saveQuote(input)).toMatchObject({ issues: refused });
    const options = (await getPartOptions(input))!;
    expect(options.blocked).toMatchObject(refused);
    // The customer can still say which material they want.
    expect(options.materials.length).toBeGreaterThan(0);

    await db().update(rateCards).set({ placeholder: false });
    expect(await priceConfiguration(input)).toMatchObject({ status: "priced" });
  } finally {
    Object.assign(env(), local);
    await db().update(rateCards).set({ placeholder: true });
  }
});

test("bad quantities are refused", async () => {
  for (const quantity of [0, -1, 1.5, 100_001, NaN]) {
    await expect(
      priceConfiguration({ partId, ownerId, configuration, quantity }),
    ).rejects.toThrow();
  }
});

test("a price for measurements the customer never saw is refused", async () => {
  const input = { partId, ownerId, configuration, quantity: 1 };
  const current = { ...input, measuredAt: measuredAt.toISOString() };
  expect(await priceConfiguration(current)).toMatchObject({ status: "priced" });
  const stale = { ...input, measuredAt: new Date(0).toISOString() };
  expect(await priceConfiguration(stale)).toMatchObject({ issues: [{ code: "not_analyzed" }] });
  expect(await saveQuote(stale)).toMatchObject({ issues: [{ code: "not_analyzed" }] });
});

test("options list what is offered, with no rates", async () => {
  const options = await getPartOptions({ partId, ownerId });
  expect(options?.process).toBe("sheet");
  expect(options?.materials.map(({ id }) => id)).toEqual([
    "steel-a36",
    "stainless-304",
    "aluminum-5052",
    "aluminum-6061",
  ]);
  expect(options?.materials[0].stock).toHaveLength(6);
  expect(options?.services.map(({ id }) => id)).toEqual(["deburring", "powder-coat"]);
  expect(Object.keys(options!.materials[0].stock[0]).sort()).toEqual([
    "id",
    "issue",
    "label",
    "process",
    "thicknessIn",
  ]);
});

test("a new rate card replaces the old one, and a future one doesn't yet", async () => {
  const [stock] = await db().select().from(sheetStock);
  const addCard = async (activeFrom: Date | null) => {
    const [old] = await db().select().from(rateCards);
    const { id } = (
      await db()
        .insert(rateCards)
        .values({ ...old, id: undefined, activeFrom })
        .returning()
    )[0];
    const [rate] = await db()
      .select()
      .from(sheetRates)
      .where(eq(sheetRates.sheetStockId, stock.id));
    await db()
      .insert(sheetRates)
      .values({ ...rate, rateCardId: id });
  };
  const offered = async () =>
    (await getPartOptions({ partId, ownerId }))!.materials.flatMap((m) => m.stock).length;

  await addCard(null);
  await addCard(new Date(Date.now() + 60_000));
  expect(await offered()).toBe(24);
  await addCard(new Date());
  expect(await offered()).toBe(1);
});

test("a quote waits for a part that is being measured again", async () => {
  await db().transaction(async (tx) => {
    await tx.select().from(parts).where(eq(parts.id, partId)).for("update");
    const saving = saveQuote({ partId, ownerId, configuration, quantity: 3 });
    const first = await Promise.race([
      saving.then(() => "saved"),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 200)),
    ]);
    expect(first).toBe("waiting");
    await tx.update(parts).set({ status: "analyzing" }).where(eq(parts.id, partId));
    pending = saving;
  });
  expect(await pending).toMatchObject({ issues: [{ code: "not_analyzed" }] });
});
