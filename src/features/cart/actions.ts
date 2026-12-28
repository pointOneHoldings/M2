"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  partConfigurationSchema,
  quantitySchema,
  type PartConfiguration,
} from "@/contracts/configuration";
import { getCurrentUser, getOrCreateOwnerId } from "@/server/session";
import {
  addCustomQuote,
  addPart,
  removeItem,
  repriceItem,
  type AddResult,
  type RepriceResult,
} from "./cart";
import { GUEST_COOKIE } from "./guest-choice";

const addSchema = z.object({
  partId: z.uuid(),
  configuration: partConfigurationSchema,
  quantity: quantitySchema,
  replaceItemId: z.uuid().optional().catch(undefined),
  measuredAt: z.string().optional(),
});

/**
 * `replaceItemId` changes that cart line. If the line is gone, the part is simply added.
 * `measuredAt` is the `analyzedAt` of the part the customer saw, so an old tab can't order
 * a size it never showed.
 */
export async function addToCart(input: {
  partId: string;
  configuration: PartConfiguration;
  quantity: number;
  replaceItemId?: string;
  measuredAt?: string;
}): Promise<AddResult> {
  const wanted = addSchema.parse(input);
  const result = await addPart({ ...wanted, ownerId: await getOrCreateOwnerId() });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Adds the price we offered for a custom quote. */
export async function addQuoteToCart(
  quoteId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = z.uuid().parse(quoteId);
  const result = await addCustomQuote(await getOrCreateOwnerId(), id);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Also brings an out-of-date line back to today's price, by keeping its quantity. */
export async function setCartQuantity(itemId: string, quantity: number): Promise<RepriceResult> {
  const id = z.uuid().parse(itemId);
  const wanted = quantitySchema.safeParse(quantity);
  if (!wanted.success) return { ok: false, message: "Enter a whole number from 1 to 100,000." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Your cart has expired. Please add the part again." };
  const result = await repriceItem(user.id, id, wanted.data);
  revalidatePath("/cart");
  return result;
}

export async function removeFromCart(itemId: string) {
  const id = z.uuid().parse(itemId);
  const user = await getCurrentUser();
  if (user) await removeItem(user.id, id);
  revalidatePath("/", "layout");
}

/** Remembers the answer, so the sign-in question is asked once. */
export async function continueAsGuest() {
  (await cookies()).set(GUEST_COOKIE, "1", { httpOnly: true, sameSite: "lax", path: "/" });
  revalidatePath("/cart");
}
