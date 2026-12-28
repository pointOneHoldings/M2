import { and, eq, inArray, sql } from "drizzle-orm";
import { cartItems, carts, customQuoteRequests, db, files, orders, parts, user } from "@/db";

/** Tables whose rows simply change owner. Carts are merged below. */
export const guestTables = [files, parts, orders, customQuoteRequests];

/**
 * Gives a guest's work to the account they just signed in to, then deletes the guest. The
 * database refuses the deletion while anything still belongs to them, so a new table with an
 * owner has to be added here.
 */
export async function moveGuestData({ guestId, userId }: { guestId: string; userId: string }) {
  if (guestId === userId) return;
  await db().transaction(async (tx) => {
    // Waits for uploads already being saved. Later ones fail, rather than going to a lost guest.
    await tx.select().from(user).where(eq(user.id, guestId)).for("update");
    for (const table of guestTables) {
      await tx.update(table).set({ ownerId: userId }).where(eq(table.ownerId, guestId));
    }

    // An account has one active cart, so the guest's items join the cart that's already there.
    const active = await tx
      .select({ id: carts.id, ownerId: carts.ownerId })
      .from(carts)
      .where(and(inArray(carts.ownerId, [guestId, userId]), eq(carts.status, "active")))
      .for("update");
    const from = active.find((cart) => cart.ownerId === guestId);
    const to = active.find((cart) => cart.ownerId === userId);
    if (from && to) {
      await tx
        .insert(cartItems)
        .select(
          tx
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              cartId: sql<string>`${to.id}::uuid`.as("cart_id"),
              quoteId: cartItems.quoteId,
              createdAt: cartItems.createdAt,
            })
            .from(cartItems)
            .where(eq(cartItems.cartId, from.id)),
        )
        .onConflictDoNothing();
      await tx.delete(carts).where(eq(carts.id, from.id));
    }
    await tx.update(carts).set({ ownerId: userId }).where(eq(carts.ownerId, guestId));
    await tx.delete(user).where(and(eq(user.id, guestId), eq(user.isAnonymous, true)));
  });
}
