import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { PartConfiguration } from "@/contracts/configuration";
import {
  cartItems,
  carts,
  customQuoteRequests,
  db,
  quotes,
  rateCards,
  shippingRates,
  user,
} from "@/db";
import { seedCatalog } from "@/db/seed";
import { env } from "@/server/env";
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

test("a page showing an old size can't add the part", async () => {
  expect((await add(1, { measuredAt: new Date(0).toISOString() })).ok).toBe(false);
});

test("an expired price, a small order and an oversized one can't be checked out", async () => {
  await add(10);
  await db()
    .update(quotes)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(quotes.partId, partId));
  expect((await getCart(ownerId)).lines[0].expired).toBe(true);

  await db().delete(carts);
  await db().update(rateCards).set({ minOrderCents: 1_000_000 });
  await add(1);
  expect((await getCart(ownerId)).blocker).toBe("below_minimum");
  await db().update(rateCards).set({ minOrderCents: 2900 });

  await add(1000);
  expect((await getCart(ownerId)).blocker).toBe("needs_freight");
});

const saveCustom = async (values: object) => {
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
  await db().insert(customQuoteRequests).values({
    ownerId,
    partId,
    status: "answered",
    quoteId: quote.id,
    quantity: quote.quantity,
    contactName: "Owner",
    contactEmail: "owner@example.com",
  });
  return quote.id;
};

test("agreed shipping is added as it is, and its part stays out of the rates", async () => {
  await add(10);
  const [parcel] = (await getCart(ownerId)).shipping;
  const huge = { unitWeightLb: 900, unitSizeIn: [200, 90, 1], analysis: null };
  await addCustomQuote(ownerId, await saveCustom({ ...huge, shippingCents: 25_000 }));
  const both = await getCart(ownerId);
  expect(both.blocker).toBeNull();
  expect(both.shipping).toEqual([{ ...parcel, priceCents: parcel.priceCents + 25_000 }]);

  await removeItem(ownerId, both.lines[0].itemId);
  const alone = await getCart(ownerId);
  expect(alone.blocker).toBeNull();
  expect(alone.shipping).toMatchObject([{ rateId: "agreed", priceCents: 25_000 }]);
});

test("missing rates and an overfull cart say what's wrong", async () => {
  await add(1);
  const rates = await db().delete(shippingRates).returning();
  expect((await getCart(ownerId)).blocker).toBe("no_rates");
  await db().insert(shippingRates).values(rates);

  const [cart] = await db().select().from(carts);
  const extra = await Promise.all(Array.from({ length: MAX_CART_LINES }, () => saveCustom({})));
  await db()
    .insert(cartItems)
    .values(extra.map((quoteId) => ({ cartId: cart.id, quoteId })));
  expect((await getCart(ownerId)).blocker).toBe("too_many");
});

test("a live site never ships at placeholder rates", async () => {
  const local = { ...env() };
  await add(10);
  Object.assign(env(), { NODE_ENV: "production", ALLOW_STAND_INS: false });
  try {
    expect((await getCart(ownerId)).blocker).toBe("no_rates");
  } finally {
    Object.assign(env(), local);
  }
});

test("a price that was replaced can't be bought, and the new one takes its place", async () => {
  const old = await saveCustom({});
  const newer = await saveCustom({ unitPriceCents: 9000, totalCents: 45_000 });
  await addCustomQuote(ownerId, old);
  const request = eq(customQuoteRequests.quoteId, old);
  await db().update(customQuoteRequests).set({ quoteId: newer }).where(request);
  expect((await getCart(ownerId)).blocker).toBe("expired");
  expect((await addCustomQuote(ownerId, old)).ok).toBe(false);
  await addCustomQuote(ownerId, newer);
  const cart = await getCart(ownerId);
  expect(cart.lines.map((line) => line.quote.id)).toEqual([newer]);
  expect(cart.blocker).toBeNull();

  await db().update(customQuoteRequests).set({ status: "declined" });
  expect((await getCart(ownerId)).blocker).toBe("expired");
});

test("an order Stripe couldn't take is stopped in the cart", async () => {
  const quoteId = await saveCustom({
    quantity: 1,
    unitPriceCents: 90_000_000,
    totalCents: 90_000_000,
  });
  await addCustomQuote(ownerId, quoteId);
  expect((await getCart(ownerId)).blocker).toBe("above_maximum");
});

test("a custom quote goes in the cart for its owner, at its own quantity", async () => {
  const quoteId = await saveCustom({});
  expect((await addCustomQuote("other", quoteId)).ok).toBe(false);
  expect((await addCustomQuote(ownerId, await saveCustom({ expiresAt: new Date(0) }))).ok).toBe(
    false,
  );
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
