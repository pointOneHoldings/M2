import { eq, getTableName, like, sql } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import {
  cartItems,
  carts,
  db,
  files,
  orders,
  parts,
  quotes,
  rateCards,
  session,
  sheetStock,
  user,
  verification,
} from "@/db";
import { seedCatalog } from "@/db/seed";
import { partAnalysisSchema } from "@/contracts/cad";
import flatSample from "../../contracts/cad-reader/examples/response.flat-dxf.json";
import { grantAdmin } from "./admins";
import { auth } from "./auth";
import { guestTables } from "./guests";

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
      analysis: partAnalysisSchema.parse(flatSample.analysis),
      unitWeightLb: 6.8,
      unitSizeIn: [12, 8, 0.25],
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
  // They had already started to check out.
  const [order] = await db()
    .insert(orders)
    .values({
      ownerId: guest.ownerId,
      contactEmail: "two-carts@example.com",
      shippingAddress: {
        name: "Test",
        line1: "1 Main St",
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        country: "US",
      },
      shipping: { name: "Ground", carrier: "UPS", minDays: 2, maxDays: 5 },
      subtotalCents: 3_000_000_000,
      shippingCents: 0,
      taxCents: 0,
      totalCents: 3_000_000_000,
    })
    .returning();
  const signedIn = await call(
    "/sign-in/email",
    { email: "two-carts@example.com", password },
    guest.cookie,
  );
  expect(signedIn.status).toBe(200);
  expect(await cartOf(id)).toEqual([first.id, guest.quote.id].sort());
  const [moved] = await db().select().from(orders).where(eq(orders.id, order.id));
  expect(moved).toMatchObject({ ownerId: id, totalCents: 3_000_000_000 });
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

test("a renewed session sends the browser a new cookie", async () => {
  const guest = await call("/sign-in/anonymous", {});
  await db()
    .update(session)
    .set({ expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30) })
    .where(eq(session.userId, guest.data.user.id));
  const headers = new Headers({ cookie: guest.cookie });
  const expiry = async () =>
    (await db().select().from(session).where(eq(session.userId, guest.data.user.id)))[0].expiresAt;
  const before = await expiry();

  await auth().api.getSession({ headers, query: { disableRefresh: true } });
  expect(await expiry()).toEqual(before);

  const renewed = await auth().handler(
    new Request("http://localhost:3000/api/auth/get-session", { headers }),
  );
  expect(renewed.headers.getSetCookie().join()).toContain("session_token");
  expect((await expiry()).getTime()).toBeGreaterThan(before.getTime());
});

test("becoming an admin locks out whoever created the account", async () => {
  const email = "boss@example.com";
  const stranger = await signUp(email);
  expect(await grantAdmin("nobody@example.com")).toBe(false);
  expect(await grantAdmin(" Boss@Example.com ")).toBe(true);

  const headers = new Headers({ cookie: stranger.cookie });
  expect(await auth().api.getSession({ headers })).toBeNull();
  expect((await call("/sign-in/email", { email, password })).status).toBe(401);

  // The owner of the inbox chooses a new password and gets in.
  await call("/request-password-reset", { email, redirectTo: "/reset-password" });
  const [{ identifier }] = await db()
    .select()
    .from(verification)
    .where(like(verification.identifier, "reset-password:%"));
  const token = identifier.replace("reset-password:", "");
  const newPassword = "only the owner knows";
  expect((await call("/reset-password", { newPassword, token })).status).toBe(200);
  const signedIn = await call("/sign-in/email", { email, password: newPassword });
  expect(signedIn.data.user.role).toBe("admin");
});

test("every table with an owner is moved when a guest signs in", async () => {
  // Better Auth only logs a guest it couldn't delete, so a forgotten table would lose work quietly.
  const { rows } = await db().execute<{ table_name: string }>(
    sql`select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'owner_id' order by table_name`,
  );
  const owned = rows.map((row) => row.table_name);
  expect(owned).toEqual([...guestTables, carts].map(getTableName).sort());
});

test("an upload saved while the guest signs in goes to the account", async () => {
  const guest = await call("/sign-in/anonymous", {});
  const ownerId: string = guest.data.user.id;
  let signedUp: ReturnType<typeof signUp> | undefined;
  await db().transaction(async (tx) => {
    await tx.insert(files).values({
      ownerId,
      name: "late.dxf",
      purpose: "cad",
      storageKey: crypto.randomUUID(),
      contentType: "x/y",
    });
    signedUp = signUp("mid-upload@example.com", guest.cookie);
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  const { status, data } = await signedUp!;
  expect(status).toBe(200);
  expect(await db().select().from(files).where(eq(files.ownerId, data.user.id))).toHaveLength(1);
  expect(await db().select().from(user).where(eq(user.id, ownerId))).toHaveLength(0);
});
