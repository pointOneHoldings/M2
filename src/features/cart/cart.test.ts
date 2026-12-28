import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { PartConfiguration } from "@/contracts/configuration";
import { carts, db, parts, quotes, rateCards, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { addMeasuredPart, flatAnalysis, steelPlate } from "../../../tests/cart-fixtures";
import { emptyDatabase } from "../../../tests/empty-database";
import { addCustomQuote, addPart, MAX_CART_LINES, removeItem, repriceItem } from "./cart";
import { getCart } from "./queries";

const ownerId = "owner";
let partId: string;
let configuration: PartConfiguration;

beforeAll(async () => {
  await emptyDatabase();
  await seedCatalog(db());
  await db()
    .insert(user)
    .values([
      { id: ownerId, name: "Owner", email: "owner@example.com" },
      { id: "other", name: "Other", email: "other@example.com" },
    ]);
  configuration = await steelPlate();
});
beforeEach(async () => {
  await db().delete(carts);
  partId = (await addMeasuredPart(ownerId)).id;
});
afterAll(emptyDatabase);

const add = (quantity: number, more = {}) =>
  addPart({ ownerId, partId, configuration, quantity, ...more });

test("adds a part with its price, words and shipping", async () => {
  expect(await add(10)).toEqual({ ok: true });
  const cart = await getCart(ownerId);
  expect(cart.lines).toHaveLength(1);
  expect(cart.lines[0].description).toBe("Mild steel A36, 1/4 in · Deburring");
  expect(cart.lines[0].quote).not.toHaveProperty("costBreakdown");
  expect(cart.subtotalCents).toBe(cart.lines[0].quote.totalCents);
  // 93.77 sq in × 0.25 in × 0.284 lb is 6.66 lb each, so 67 lb in one box.
  expect(cart.shipping).toMatchObject([{ boxes: 1, priceCents: 1200 + 67 * 60 }]);
  expect(cart.blocker).toBeNull();
});

test("changing a quantity or editing a line prices it again without adding another", async () => {
  await add(1);
  const [line] = (await getCart(ownerId)).lines;
  expect(await repriceItem(ownerId, line.itemId, 100)).toEqual({ ok: true });
  const cart = await getCart(ownerId);
  expect(cart.lines).toHaveLength(1);
  expect(cart.lines[0].quote.quantity).toBe(100);
  expect(cart.lines[0].quote.unitPriceCents).toBeLessThan(line.quote.unitPriceCents);

  await add(3, { replaceItemId: line.itemId });
  expect((await getCart(ownerId)).lines.map((l) => l.quote.quantity)).toEqual([3]);
  await removeItem(ownerId, line.itemId);
  await add(4, { replaceItemId: line.itemId });
  expect((await getCart(ownerId)).lines.map((l) => l.quote.quantity)).toEqual([4]);
});

test("nobody can change or fill someone else's cart", async () => {
  await add(2);
  const [line] = (await getCart(ownerId)).lines;
  await removeItem("other", line.itemId);
  expect((await repriceItem("other", line.itemId, 5)).ok).toBe(false);
  expect((await addPart({ ownerId: "other", partId, configuration, quantity: 1 })).ok).toBe(false);
  expect((await getCart(ownerId)).lines[0].quote.quantity).toBe(2);
  expect((await getCart("other")).blocker).toBe("empty");
});

test("a part measured again after it was priced must be repriced", async () => {
  await add(10);
  await db()
    .update(parts)
    .set({ analysis: { ...flatAnalysis, areaSqIn: 60 }, analyzedAt: new Date() })
    .where(eq(parts.id, partId));
  const stale = await getCart(ownerId);
  expect(stale.blocker).toBe("line_problem");
  expect(stale.lines[0].problem).toBe("part_changed");
  await repriceItem(ownerId, stale.lines[0].itemId, 10);
  expect((await getCart(ownerId)).blocker).toBeNull();
});

test("an expired price, a small order and an oversized one can't be checked out", async () => {
  await add(10);
  await db()
    .update(quotes)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(quotes.partId, partId));
  expect((await getCart(ownerId)).lines[0].problem).toBe("expired");

  await db().delete(carts);
  await db().update(rateCards).set({ minOrderCents: 1_000_000 });
  await add(1);
  expect((await getCart(ownerId)).blocker).toBe("below_minimum");
  await db().update(rateCards).set({ minOrderCents: 2900 });

  await add(1000);
  expect((await getCart(ownerId)).blocker).toBe("needs_freight");
});

test("a custom quote goes in the cart for its owner, at its own quantity", async () => {
  const save = async (values: object) => {
    const [quote] = await db()
      .insert(quotes)
      .values({
        partId,
        source: "custom",
        configuration: { process: "custom", description: "Titanium, polished" },
        analysis: flatAnalysis,
        unitWeightLb: 3,
        unitSizeIn: [12, 8, 0.25],
        quantity: 5,
        unitPriceCents: 2000,
        totalCents: 10_000,
        productionDays: 9,
        expiresAt: new Date(Date.now() + 60_000),
        ...values,
      })
      .returning();
    return quote.id;
  };
  const quoteId = await save({});
  expect((await addCustomQuote("other", quoteId)).ok).toBe(false);
  expect((await addCustomQuote(ownerId, await save({ expiresAt: new Date(0) }))).ok).toBe(false);
  expect(await addCustomQuote(ownerId, quoteId)).toEqual({ ok: true });
  expect(await addCustomQuote(ownerId, quoteId)).toEqual({ ok: true });
  const cart = await getCart(ownerId);
  expect(cart).toMatchObject({ subtotalCents: 10_000, productionDays: 9 });
  expect(cart.lines[0].description).toBe("Titanium, polished");
  expect((await repriceItem(ownerId, cart.lines[0].itemId, 50)).ok).toBe(false);
});

test("a cart has a limit, even for requests at the same moment", async () => {
  const results = await Promise.all(Array.from({ length: MAX_CART_LINES + 3 }, () => add(1)));
  expect(results.filter((result) => result.ok)).toHaveLength(MAX_CART_LINES);
});
