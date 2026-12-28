import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { cartItems, carts, db, files, parts, quotes, rateCards, sheetStock, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { auth } from "./auth";

beforeAll(async () => {
  expect(await seedCatalog(db())).toBe(true);
  expect(await seedCatalog(db())).toBe(false);
});

const password = "correct horse battery";

/** Calls the real HTTP handler, carrying cookies like a browser. */
async function call(path: string, body: object, cookie = "") {
  const response = await auth().handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
      body: JSON.stringify(body),
    }),
  );
  const cookies = response.headers.getSetCookie().map((c) => c.split(";")[0]);
  return { status: response.status, cookie: cookies.join("; "), data: await response.json() };
}

const signUp = (email: string, cookie?: string, extra = {}) =>
  call("/sign-up/email", { name: "Test", email, password, ...extra }, cookie);

async function guestWithCart(name: string) {
  const guest = await call("/sign-in/anonymous", {});
  const ownerId: string = guest.data.user.id;
  const quote = await addToCart(ownerId, name);
  return { ...guest, ownerId, quote };
}

async function addToCart(ownerId: string, name: string) {
  const [card] = await db().select().from(rateCards);
  const [stock] = await db().select().from(sheetStock);
  const [file] = await db()
    .insert(files)
    .values({ ownerId, name, purpose: "cad", storageKey: crypto.randomUUID(), contentType: "x/y" })
    .returning();
  const [part] = await db()
    .insert(parts)
    .values({ ownerId, name, format: "dxf", sourceFileId: file.id })
    .returning();
  const [quote] = await db()
    .insert(quotes)
    .values({
      partId: part.id,
      rateCardId: card.id,
      configuration: { process: "sheet", sheetStockId: stock.id, bends: null, services: [] },
      quantity: 2,
      unitPriceCents: 500,
      totalCents: 1000,
      productionDays: 5,
      expiresAt: new Date(Date.now() + 1e9),
    })
    .returning();
  const [existing] = await db().select().from(carts).where(eq(carts.ownerId, ownerId));
  const cart = existing ?? (await db().insert(carts).values({ ownerId }).returning())[0];
  await db().insert(cartItems).values({ cartId: cart.id, quoteId: quote.id });
  return quote;
}

async function cartOf(ownerId: string) {
  const rows = await db()
    .select({ quoteId: cartItems.quoteId })
    .from(carts)
    .innerJoin(cartItems, eq(cartItems.cartId, carts.id))
    .where(eq(carts.ownerId, ownerId));
  return rows.map((row) => row.quoteId).sort();
}

test("a guest who signs up keeps their parts and cart", async () => {
  const guest = await guestWithCart("plate");
  const account = await signUp("guest-up@example.com", guest.cookie);
  expect(account.status).toBe(200);
  const id = account.data.user.id;
  expect(id).not.toBe(guest.ownerId);
  expect(await cartOf(id)).toEqual([guest.quote.id]);
  expect(await db().select().from(parts).where(eq(parts.ownerId, id))).toHaveLength(1);
  expect(await db().select().from(user).where(eq(user.id, guest.ownerId))).toHaveLength(0);
});

test("a guest who signs in to an account with a cart gets both carts together", async () => {
  const account = await signUp("two-carts@example.com");
  const id = account.data.user.id;
  const first = await addToCart(id, "old");
  const guest = await guestWithCart("new");
  const signedIn = await call(
    "/sign-in/email",
    { email: "two-carts@example.com", password },
    guest.cookie,
  );
  expect(signedIn.status).toBe(200);
  expect(await cartOf(id)).toEqual([first.id, guest.quote.id].sort());
  expect(await db().select().from(carts).where(eq(carts.ownerId, id))).toHaveLength(1);
  expect(await db().select().from(user).where(eq(user.id, guest.ownerId))).toHaveLength(0);
});

test("a failed sign-in moves nothing", async () => {
  const guest = await guestWithCart("mine");
  const failed = await call(
    "/sign-in/email",
    { email: "two-carts@example.com", password: "wrong password" },
    guest.cookie,
  );
  expect(failed.status).toBe(401);
  expect(await cartOf(guest.ownerId)).toEqual([guest.quote.id]);
});

test("nobody can make themselves an admin", async () => {
  await signUp("sneaky@example.com", undefined, { role: "admin" });
  const account = await signUp("sneaky2@example.com");
  await call("/update-user", { role: "admin" }, account.cookie);
  const admins = await db().select().from(user).where(eq(user.role, "admin"));
  expect(admins).toEqual([]);
});
