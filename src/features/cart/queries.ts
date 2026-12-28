import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { cache } from "react";
import { z } from "zod";
import type { QuotedConfiguration } from "@/contracts/configuration";
import type { SavedQuote } from "@/contracts/pricing";
import { cartItems, carts, db, files, parts, quotes, shippingRates } from "@/db";
import { describeConfiguration, getActiveRateCard, hasRealRates } from "@/features/pricing";
import { getCurrentUser } from "@/server/session";
import { isOffered, MAX_CART_LINES } from "./cart";
import { agreedShipping, shippingOptions, type ShippingOption } from "./shipping";

const quoteColumns = {
  id: quotes.id,
  partId: quotes.partId,
  configuration: quotes.configuration,
  quantity: quotes.quantity,
  unitPriceCents: quotes.unitPriceCents,
  totalCents: quotes.totalCents,
  productionDays: quotes.productionDays,
  shippingCents: quotes.shippingCents,
  unitWeightLb: quotes.unitWeightLb,
  unitSizeIn: quotes.unitSizeIn,
  expiresAt: quotes.expiresAt,
};

const isActiveCartOf = (ownerId: string) =>
  and(eq(carts.ownerId, ownerId), eq(carts.status, "active"), eq(parts.ownerId, ownerId));

/** Null when the item isn't in the current visitor's cart. */
export async function getCartItem(itemId: string): Promise<SavedQuote | null> {
  const user = await getCurrentUser();
  if (!user || !z.uuid().safeParse(itemId).success) return null;
  const [item] = await db()
    .select(quoteColumns)
    .from(cartItems)
    .innerJoin(carts, eq(carts.id, cartItems.cartId))
    .innerJoin(quotes, eq(quotes.id, cartItems.quoteId))
    .innerJoin(parts, eq(parts.id, quotes.partId))
    .where(and(eq(cartItems.id, itemId), isActiveCartOf(user.id)));
  return item ?? null;
}

export const countCartItems = cache(async (ownerId: string) => {
  const [row] = await db()
    .select({ items: count() })
    .from(cartItems)
    .innerJoin(carts, eq(carts.id, cartItems.cartId))
    .where(and(eq(carts.ownerId, ownerId), eq(carts.status, "active")));
  return row.items;
});

export type CartLine = Awaited<ReturnType<typeof loadLines>>[number];

async function loadLines(ownerId: string) {
  const rows = await db()
    .select({
      itemId: cartItems.id,
      quote: quoteColumns,
      analysis: quotes.analysis,
      source: quotes.source,
      offered: isOffered(),
      partName: parts.name,
      svgKey: files.storageKey,
    })
    .from(cartItems)
    .innerJoin(carts, eq(carts.id, cartItems.cartId))
    .innerJoin(quotes, eq(quotes.id, cartItems.quoteId))
    .innerJoin(parts, eq(parts.id, quotes.partId))
    .leftJoin(files, eq(files.id, parts.svgFileId))
    .where(isActiveCartOf(ownerId))
    .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
  const now = new Date();
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      description: await describe(row.quote.configuration),
      expired: row.quote.expiresAt < now || !row.offered,
    })),
  );
}

async function describe(configuration: QuotedConfiguration) {
  const { material, services } = await describeConfiguration(configuration);
  return [material, ...services].join(" · ");
}

export type Cart = {
  lines: CartLine[];
  subtotalCents: number;
  minOrderCents: number;
  shipping: ShippingOption[];
  /** The longest production time in the cart. */
  productionDays: number;
  /** What stops this cart from being ordered. */
  blocker:
    | "empty"
    | "too_many"
    | "expired"
    | "below_minimum"
    | "above_maximum"
    | "no_rates"
    | "needs_freight"
    | null;
};

/** Stripe takes up to $999,999.99 at once. This leaves room for tax and shipping. */
const MAX_SUBTOTAL_CENTS = 80_000_000;

/** The owner's cart with everything checkout needs, from the saved prices and today's rates. */
export async function getCart(ownerId: string): Promise<Cart> {
  const lines = await loadLines(ownerId);
  const card = await getActiveRateCard();
  const rates =
    card && hasRealRates({ card })
      ? await db()
          .select()
          .from(shippingRates)
          .where(eq(shippingRates.rateCardId, card.id))
          .orderBy(asc(shippingRates.sortOrder), asc(shippingRates.baseCents))
      : [];
  const subtotalCents = lines.reduce((total, line) => total + line.quote.totalCents, 0);
  const minOrderCents = card?.minOrderCents ?? 0;
  const parcels = lines.map(({ quote }) => quote).filter((quote) => quote.shippingCents === null);
  const agreedCents = lines.reduce((total, { quote }) => total + (quote.shippingCents ?? 0), 0);
  const shipping =
    parcels.length === 0
      ? [agreedShipping(agreedCents)]
      : shippingOptions(parcels, rates).map((option) => ({
          ...option,
          priceCents: option.priceCents + agreedCents,
        }));
  return {
    lines,
    subtotalCents,
    minOrderCents,
    shipping,
    productionDays: Math.max(0, ...lines.map((line) => line.quote.productionDays)),
    blocker:
      lines.length === 0
        ? "empty"
        : lines.length > MAX_CART_LINES // Signing in can merge two carts.
          ? "too_many"
          : lines.some((line) => line.expired)
            ? "expired"
            : subtotalCents < minOrderCents
              ? "below_minimum"
              : subtotalCents > MAX_SUBTOTAL_CENTS
                ? "above_maximum"
                : shipping.length > 0
                  ? null
                  : rates.length === 0
                    ? "no_rates"
                    : "needs_freight",
  };
}
