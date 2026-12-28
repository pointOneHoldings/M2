/** Changes to a cart. The actions wrap these with who is asking. */
import "server-only";
import { and, count, eq, exists, inArray, ne, notExists, sql } from "drizzle-orm";
import type { PartConfiguration } from "@/contracts/configuration";
import type { ConfigurationIssue } from "@/contracts/pricing";
import { cartItems, carts, customQuoteRequests, db, parts, quotes } from "@/db";
import { saveQuote } from "@/features/pricing";

/** Stripe takes at most 100 lines, one of which is shipping. */
export const MAX_CART_LINES = 50;

const activeCartIds = (ownerId: string) =>
  db()
    .select({ id: carts.id })
    .from(carts)
    .where(and(eq(carts.ownerId, ownerId), eq(carts.status, "active")));

const itemOf = (ownerId: string, itemId: string) =>
  and(eq(cartItems.id, itemId), inArray(cartItems.cartId, activeCartIds(ownerId)));

/** Adds a quote, or points an existing line at it. False when the cart is full. */
export async function putInCart(ownerId: string, quoteId: string, replaceItemId?: string) {
  if (replaceItemId) {
    const replaced = await db()
      .update(cartItems)
      .set({ quoteId })
      .where(itemOf(ownerId, replaceItemId))
      .returning({ id: cartItems.id });
    if (replaced.length > 0) return true;
  }
  return db().transaction(async (tx) => {
    // The update makes a second request wait here, so the count below is right.
    const [cart] = await tx
      .insert(carts)
      .values({ ownerId })
      .onConflictDoUpdate({
        target: carts.ownerId,
        targetWhere: sql`${carts.status} = 'active'`,
        set: { updatedAt: new Date() },
      })
      .returning();
    const [{ lines }] = await tx
      .select({ lines: count() })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));
    if (lines >= MAX_CART_LINES) return false;
    await tx.insert(cartItems).values({ cartId: cart.id, quoteId }).onConflictDoNothing();
    return true;
  });
}

export type AddResult = { ok: true } | { ok: false; issues: ConfigurationIssue[] };

export async function addPart(input: {
  ownerId: string;
  partId: string;
  configuration: PartConfiguration;
  quantity: number;
  replaceItemId?: string;
  measuredAt?: string;
}): Promise<AddResult> {
  const { replaceItemId, ...wanted } = input;
  const saved = await saveQuote(wanted);
  if ("issues" in saved) return { ok: false, issues: saved.issues };
  if (await putInCart(input.ownerId, saved.quote.id, replaceItemId)) return { ok: true };
  return {
    ok: false,
    issues: [
      {
        code: "not_offered",
        message: `A cart holds up to ${MAX_CART_LINES} parts. Check out, then start another order.`,
        resolution: "fix",
      },
    ],
  };
}

/** The request that offers a custom quote now. An admin can send a new price or take it back. */
const currentOffer = () =>
  db()
    .select()
    .from(customQuoteRequests)
    .where(
      and(eq(customQuoteRequests.quoteId, quotes.id), eq(customQuoteRequests.status, "answered")),
    );

/** Whether a quote can still be bought, apart from its date. */
export const isOffered = () =>
  sql<boolean>`(${quotes.source} = 'instant' or ${exists(currentOffer())})`;

const removeReplacedQuotes = (ownerId: string, partId: string, quoteId: string) =>
  db()
    .delete(cartItems)
    .where(
      and(
        inArray(cartItems.cartId, activeCartIds(ownerId)),
        inArray(
          cartItems.quoteId,
          db()
            .select({ id: quotes.id })
            .from(quotes)
            .where(
              and(
                eq(quotes.partId, partId),
                eq(quotes.source, "custom"),
                ne(quotes.id, quoteId),
                notExists(currentOffer()),
              ),
            ),
        ),
      ),
    );

/** For a price a person worked out. It's already saved, so it only has to be the customer's. */
export async function addCustomQuote(
  ownerId: string,
  quoteId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const [quote] = await db()
    .select({ partId: quotes.partId, expiresAt: quotes.expiresAt, offered: isOffered() })
    .from(quotes)
    .innerJoin(parts, eq(parts.id, quotes.partId))
    .where(and(eq(quotes.id, quoteId), eq(quotes.source, "custom"), eq(parts.ownerId, ownerId)));
  if (!quote) return { ok: false, message: "We couldn't find that quote." };
  if (quote.expiresAt < new Date())
    return { ok: false, message: "This quote has expired. Please ask us for a new one." };
  if (!quote.offered)
    return { ok: false, message: "This price was replaced. Reload the page to see the new one." };
  await removeReplacedQuotes(ownerId, quote.partId, quoteId);
  if (await putInCart(ownerId, quoteId)) return { ok: true };
  return { ok: false, message: `A cart holds up to ${MAX_CART_LINES} parts.` };
}

export type RepriceResult = { ok: true } | { ok: false; message: string };

/** Prices a line again for this quantity, at today's rates. */
export async function repriceItem(
  ownerId: string,
  itemId: string,
  quantity: number,
): Promise<RepriceResult> {
  const [item] = await db()
    .select({
      partId: quotes.partId,
      configuration: quotes.configuration,
      source: quotes.source,
    })
    .from(cartItems)
    .innerJoin(quotes, eq(quotes.id, cartItems.quoteId))
    .where(itemOf(ownerId, itemId));
  if (!item) return { ok: false, message: "This part is no longer in your cart." };
  const { partId, configuration } = item;
  if (item.source === "custom" || configuration.process === "custom")
    return { ok: false, message: "This price is for a set quantity. Ask us for a new quote." };
  const saved = await saveQuote({ partId, ownerId, configuration, quantity });
  if ("issues" in saved) return { ok: false, message: saved.issues[0].message };
  const updated = await db()
    .update(cartItems)
    .set({ quoteId: saved.quote.id })
    .where(itemOf(ownerId, itemId))
    .returning({ id: cartItems.id });
  return updated.length > 0
    ? { ok: true }
    : { ok: false, message: "This part is no longer in your cart." };
}

export const removeItem = (ownerId: string, itemId: string) =>
  db().delete(cartItems).where(itemOf(ownerId, itemId));
