import "server-only";
import { and, asc, count, desc, eq, lte } from "drizzle-orm";
import { cache } from "react";
import type { SavedQuote } from "@/contracts/pricing";
import {
  cartItems,
  carts,
  db,
  files,
  parts,
  quotes,
  rateCards,
  shippingRates,
  type Queryable,
} from "@/db";
import { getCurrentUser } from "@/server/session";
import { z } from "zod";
import { describeConfigurations } from "./catalog";
import { shippedPart, shippingOptions, type ShippingOption } from "./shipping";

/** The cost breakdown is left out on purpose: it must not reach the browser. */
const quoteColumns = {
  id: quotes.id,
  partId: quotes.partId,
  configuration: quotes.configuration,
  quantity: quotes.quantity,
  unitPriceCents: quotes.unitPriceCents,
  totalCents: quotes.totalCents,
  productionDays: quotes.productionDays,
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

/** The rates in force now. Null before any have been set. */
export async function activeRateCard(tx: Queryable = db()) {
  const [card] = await tx
    .select()
    .from(rateCards)
    .where(lte(rateCards.activeFrom, new Date()))
    .orderBy(desc(rateCards.activeFrom))
    .limit(1);
  return card ?? null;
}

export type CartLine = Awaited<ReturnType<typeof loadLines>>[number];

async function loadLines(ownerId: string, tx: Queryable) {
  const rows = await tx
    .select({
      itemId: cartItems.id,
      quote: quoteColumns,
      source: quotes.source,
      quotedAt: quotes.createdAt,
      part: parts,
      svgKey: files.storageKey,
    })
    .from(cartItems)
    .innerJoin(carts, eq(carts.id, cartItems.cartId))
    .innerJoin(quotes, eq(quotes.id, cartItems.quoteId))
    .innerJoin(parts, eq(parts.id, quotes.partId))
    .leftJoin(files, eq(files.id, parts.svgFileId))
    .where(isActiveCartOf(ownerId))
    .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
  const described = await describeConfigurations(
    rows.map((row) => row.quote.configuration),
    tx,
  );
  const now = new Date();
  return rows.map(({ part, quotedAt, ...row }, i) => {
    // Correcting a file's units measures it again, which can make the quoted price wrong.
    const measured = part.status === "ready" && part.analysis && part.analyzedAt;
    const problem: "expired" | "part_changed" | null =
      !measured || measured > quotedAt
        ? "part_changed"
        : row.quote.expiresAt < now
          ? "expired"
          : null;
    return {
      ...row,
      partName: part.name,
      analysis: part.analysis,
      description: described[i].description,
      stock: described[i].stock,
      problem,
    };
  });
}

export type Cart = {
  lines: CartLine[];
  subtotalCents: number;
  minOrderCents: number;
  shipping: ShippingOption[];
  /** The longest production time in the cart. */
  productionDays: number;
  /** What stops this cart from being ordered. */
  blocker: "empty" | "line_problem" | "below_minimum" | "needs_freight" | null;
};

/** The owner's cart with everything checkout needs, from the saved prices and today's rates. */
export async function getCart(ownerId: string, tx: Queryable = db()): Promise<Cart> {
  const lines = await loadLines(ownerId, tx);
  const card = await activeRateCard(tx);
  const rates = card
    ? await tx
        .select()
        .from(shippingRates)
        .where(eq(shippingRates.rateCardId, card.id))
        .orderBy(asc(shippingRates.sortOrder), asc(shippingRates.baseCents))
    : [];
  const subtotalCents = lines.reduce((total, line) => total + line.quote.totalCents, 0);
  const minOrderCents = card?.minOrderCents ?? 0;
  const shipping = shippingOptions(
    lines.flatMap(({ analysis, stock, quote }) =>
      analysis ? [shippedPart(analysis, stock, quote.quantity)] : [],
    ),
    rates,
  );
  return {
    lines,
    subtotalCents,
    minOrderCents,
    shipping,
    productionDays: Math.max(0, ...lines.map((line) => line.quote.productionDays)),
    blocker:
      lines.length === 0
        ? "empty"
        : lines.some((line) => line.problem)
          ? "line_problem"
          : subtotalCents < minOrderCents
            ? "below_minimum"
            : shipping.length === 0
              ? "needs_freight"
              : null,
  };
}

