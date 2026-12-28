import { eq, inArray } from "drizzle-orm";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { carts, db, orderEvents, orderItems, orders, parts, quotes, rateCards, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { addPart } from "@/features/cart/cart";
import { getCart } from "@/features/cart/queries";
import { sendEmail, type Email } from "@/server/email";
import { addMeasuredPart, flatAnalysis, steelPlate } from "../../../tests/cart-fixtures";
import { emptyDatabase } from "../../../tests/empty-database";
import { getJob, getJobFile, sendJob } from "./jobs";
import { markDelivered, removeShipment, shipOrder, startProduction } from "./lifecycle";
import { approve, closeUnpaidOrders, handleStripeEvent, refundOrder } from "./payments";
import { checkoutSchema, placeOrder } from "./place-order";
import { countWaitingOrders, getOrder, listOrders } from "./queries";
import { checkoutSessionParams, stripe } from "./stripe";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/server/session", () => ({ requireAdmin: vi.fn() }));
vi.mock("./stripe", async (original) => ({ ...(await original()), stripe: vi.fn(() => null) }));

const ownerId = "owner";
const mail = vi.mocked(sendEmail);
const sentTo = (to: string) => mail.mock.calls.map(([email]) => email).filter((e) => e.to === to);
const toShop = () => sentTo("shop@example.com");
const toAdmin = () => sentTo("admin@example.com");
const toCustomer = () => sentTo("buyer@example.com");

beforeAll(async () => {
  await emptyDatabase();
  await seedCatalog(db());
  await db()
    .insert(user)
    .values([
      { id: ownerId, name: "Owner", email: "owner@example.com" },
      { id: "admin", name: "Admin", email: "admin@example.com", role: "admin" },
    ]);
});
beforeEach(async () => {
  await db().delete(carts);
  await db()
    .update(orders)
    .set({ status: "cancelled" })
    .where(eq(orders.status, "pending_payment"));
  mail.mockReset();
  vi.mocked(stripe).mockReset().mockReturnValue(null);
});
afterAll(emptyDatabase);

const address = {
  name: "Sam Rivera",
  line1: "1 Main St",
  city: "Austin",
  state: "TX",
  postalCode: "78701",
  country: "US" as const,
};

async function fillCart(quantity = 10, owner = ownerId) {
  const part = await addMeasuredPart(owner);
  await addPart({ ownerId: owner, partId: part.id, configuration: await steelPlate(), quantity });
  return part;
}

async function checkoutInput(changes = {}, owner = ownerId) {
  const { subtotalCents, shipping } = await getCart(owner);
  return checkoutSchema.parse({
    contactEmail: "buyer@example.com",
    address,
    shippingRateId: shipping[0].rateId,
    expectedTotalCents: subtotalCents + shipping[0].priceCents,
    ...changes,
  });
}

async function newOrder() {
  const part = await fillCart();
  const placed = await placeOrder(ownerId, await checkoutInput());
  if (!("order" in placed)) throw new Error(placed.message);
  return { order: placed.order, part };
}

let eventCount = 0;
const event = (type: string, object: object) =>
  ({ id: `evt_${++eventCount}`, type, data: { object } }) as unknown as Stripe.Event;
const paidSession = (order: { id: string; totalCents: number }, taxCents = 0, more = {}) => ({
  id: `cs_${order.id}`,
  client_reference_id: order.id,
  payment_status: "paid",
  payment_intent: `pi_${order.id}`,
  amount_total: order.totalCents + taxCents,
  total_details: { amount_tax: taxCents },
  ...more,
});
const pay = (order: { id: string; totalCents: number }, taxCents = 0) =>
  handleStripeEvent(event("checkout.session.completed", paidSession(order, taxCents)));
const notesOf = (id: string) => db().select().from(orderEvents).where(eq(orderEvents.orderId, id));
const reload = async (id: string) => (await db().select().from(orders).where(eq(orders.id, id)))[0];

test("an order keeps its own copy, and the cart empties only of what was paid for", async () => {
  const { order, part } = await newOrder();
  expect((await getCart(ownerId)).lines).toHaveLength(1);
  await fillCart(20); // Added while paying.
  await db().update(parts).set({ name: "renamed", analysis: null }).where(eq(parts.id, part.id));

  await pay(order, 512);
  const paid = await reload(order.id);
  expect(paid).toMatchObject({ status: "in_production", taxCents: 512 });
  expect(paid.totalCents).toBe(order.totalCents + 512);
  expect((await getCart(ownerId)).lines.map((l) => l.quote.quantity)).toEqual([20]);

  const [item] = (await getOrder(order.id, null, order.accessToken))!.items;
  expect(item).toMatchObject({ partName: "plate", analysis: flatAnalysis, quantity: 10 });
});

test("the customer and the shop are each told once, however often Stripe calls", async () => {
  const { order } = await newOrder();
  const twice = event("checkout.session.completed", paidSession(order));
  await Promise.all([handleStripeEvent(twice), handleStripeEvent(twice), pay(order)]);
  expect(toCustomer()).toHaveLength(1);
  expect(toCustomer()[0].text).toContain(`/orders/${order.id}?token=${order.accessToken}`);
  expect(toShop()).toHaveLength(1);
  expect(toShop()[0].text).not.toMatch(/\$|buyer@example\.com/);
  expect(await sendJob(order.id)).toBe("wrong_status");
});

test("nothing is ordered at a price the customer didn't see", async () => {
  await fillCart();
  const input = await checkoutInput();
  expect(
    await placeOrder(ownerId, { ...input, expectedTotalCents: input.expectedTotalCents - 1 }),
  ).toHaveProperty("message");
  await db()
    .update(quotes)
    .set({ expiresAt: new Date(0) });
  expect(await placeOrder(ownerId, input)).toHaveProperty("message");
});

test("checks the address before anything else", () => {
  const input = { contactEmail: "a@b.co", shippingRateId: crypto.randomUUID() };
  const check = (changes: object) =>
    checkoutSchema.safeParse({
      ...input,
      expectedTotalCents: 1,
      address: { ...address, ...changes },
    }).success;
  expect(check({})).toBe(true);
  expect(check({ state: "ZZ" })).toBe(false);
  expect(check({ postalCode: "1234" })).toBe(false);
});

test("a large order waits for an admin, who can approve it", async () => {
  await db().update(rateCards).set({ reviewOrderCents: 1 });
  const { order } = await newOrder();
  await pay(order);
  await db().update(rateCards).set({ reviewOrderCents: null });
  expect((await reload(order.id)).status).toBe("in_review");
  expect(toShop()).toHaveLength(0);
  expect(toAdmin().map((email) => email.subject)).toEqual([`Order ${order.number} needs checking`]);

  expect(await approve(order.id, ownerId)).toBe(true);
  expect(await approve(order.id, ownerId)).toBe(false);
  expect((await reload(order.id)).status).toBe("in_production");
  expect(toShop()).toHaveLength(1);
  expect(toCustomer()).toHaveLength(2);
});

test("money that doesn't match, or comes after cancelling, is held for a person", async () => {
  const { order } = await newOrder();
  await handleStripeEvent(
    event("checkout.session.completed", paidSession(order, 0, { amount_total: 1 })),
  );
  expect((await reload(order.id)).status).toBe("in_review");

  const { order: late } = await newOrder();
  await handleStripeEvent(
    event("checkout.session.expired", { client_reference_id: late.id, payment_status: "unpaid" }),
  );
  expect((await reload(late.id)).status).toBe("cancelled");
  await pay(late);
  expect((await reload(late.id)).status).toBe("in_review");
  expect(toShop()).toHaveLength(0);
});

test("sessions that aren't ours or aren't paid change nothing", async () => {
  const { order } = await newOrder();
  const unpaid = { ...paidSession(order), payment_status: "unpaid" };
  await handleStripeEvent(event("checkout.session.completed", unpaid));
  await handleStripeEvent(
    event("checkout.session.completed", { ...paidSession(order), client_reference_id: "shop-2" }),
  );
  expect((await reload(order.id)).status).toBe("pending_payment");
});

test("a failed job email leaves the order ready to send again", async () => {
  const { order } = await newOrder();
  mail.mockImplementation(async ({ to }: Email) => {
    if (to.includes("shop@")) throw new Error("mail is down");
  });
  await expect(pay(order)).rejects.toThrow(); // So Stripe tries again.
  expect((await reload(order.id)).status).toBe("paid");
  expect(
    toAdmin()
      .map((email) => email.text)
      .join(),
  ).toContain(`/admin/orders/${order.id}`);
  mail.mockReset();
  expect(await sendJob(order.id)).toBe("sent");
  expect((await reload(order.id)).status).toBe("in_production");
});

test("the job sheet has the files and address but no prices, and closes on a refund", async () => {
  const { order } = await newOrder();
  await pay(order);
  const token = toShop()[0].text.match(/\/jobs\/(\w+)/)![1];
  const job = (await getJob(token))!;
  expect(job.items[0]).toMatchObject({ fileName: "plate.dxf", quantity: 10 });
  expect(JSON.stringify(job)).not.toMatch(/cents|email/i);
  expect((await getJobFile(token, job.items[0].id))?.storageKey).toMatch(/^cad\//);
  expect(await getJobFile("wrong", job.items[0].id)).toBeNull();

  expect(await refundOrder(order.id, ownerId)).toBe(true);
  expect(await refundOrder(order.id, ownerId)).toBe(false);
  expect(await getJob(token)).toBeNull();
  expect(toShop().at(-1)?.subject).toContain("STOP");
  expect(toCustomer().at(-1)?.subject).toContain("refunded");
});

test("a refund made in Stripe is recorded, and a partial one leaves the order going", async () => {
  const { order } = await newOrder();
  const refund = (refunded: boolean, orderId = order.id) =>
    handleStripeEvent(
      event("charge.refunded", {
        metadata: { order_id: orderId },
        refunded,
        amount_refunded: 1250,
      }),
    );
  // Before the payment is recorded, Stripe has to come back later.
  await expect(refund(true)).rejects.toThrow("before it was paid");
  await pay(order);
  await refund(false);
  await refund(false);
  expect((await reload(order.id)).status).toBe("in_production");
  const { events } = (await getOrder(order.id, null, order.accessToken))!;
  expect(events.filter((e) => e.message.includes("$12.50"))).toHaveLength(1);
  await refund(true);
  await refund(true);
  expect((await reload(order.id)).status).toBe("refunded");
  expect(toCustomer().filter((email) => email.subject.includes("refunded"))).toHaveLength(1);
  await refund(true, "someone else's");
});

test("Stripe's next try finishes what a crash cut short", async () => {
  const { order } = await newOrder();
  mail.mockRejectedValue(new Error("mail is down"));
  await expect(pay(order)).rejects.toThrow("mail is down");
  await expect(pay(order)).rejects.toThrow("mail is down");
  expect((await reload(order.id)).status).toBe("paid");
  const notes = await notesOf(order.id);
  expect(
    notes.filter(({ message }) => message.includes("confirmation couldn't be emailed")),
  ).toHaveLength(1);
  mail.mockReset();
  await pay(order);
  await pay(order);
  expect((await reload(order.id)).status).toBe("in_production");
  expect(toCustomer()).toHaveLength(1);
  expect(toShop()).toHaveLength(1);
  expect((await notesOf(order.id)).map(({ message }) => message).join()).not.toContain("couldn't");
});

test("two tabs can't both open a payment page", async () => {
  await fillCart();
  const input = await checkoutInput();
  const tabs = await Promise.all([placeOrder(ownerId, input), placeOrder(ownerId, input)]);
  expect(tabs.filter((tab) => "order" in tab)).toHaveLength(1);
});

test("many customers can check out at the same moment", async () => {
  const buyers = Array.from({ length: 30 }, (_, index) => `buyer-${index}`);
  await db()
    .insert(user)
    .values(buyers.map((id) => ({ id, name: id, email: `${id}@example.com` })));
  await Promise.all(buyers.map((id) => fillCart(10, id)));
  const input = await checkoutInput({}, buyers[0]);
  const placed = await Promise.all(buyers.map((id) => placeOrder(id, input)));
  await Promise.all(placed.map((result) => "order" in result && pay(result.order)));
  expect(toCustomer()).toHaveLength(30);
}, 20_000);

test("a refund tells everyone, even when the first email fails", async () => {
  const { order } = await newOrder();
  await pay(order);
  mail.mockReset();
  mail.mockRejectedValue(new Error("mail is down"));
  expect(await refundOrder(order.id, ownerId)).toBe(true);
  mail.mockReset();
  const refunded = event("charge.refunded", { metadata: { order_id: order.id }, refunded: true });
  await handleStripeEvent(refunded);
  await handleStripeEvent(refunded);
  expect(toShop().map((email) => email.subject)).toEqual([`STOP job ${order.number}: cancelled`]);
  expect(toCustomer()).toHaveLength(1);

  // Days later the bank says no.
  const failed = { id: "re_1", amount: order.totalCents, payment_intent: `pi_${order.id}` };
  await handleStripeEvent(event("refund.failed", failed));
  await handleStripeEvent(event("refund.failed", failed));
  expect(toAdmin().map((email) => email.subject)).toEqual([
    `A refund for order ${order.number} failed`,
  ]);
});

test("someone is told about a held order even when the customer's email fails", async () => {
  await db().update(rateCards).set({ reviewOrderCents: 1 });
  const { order } = await newOrder();
  mail.mockImplementation(async ({ to }: Email) => {
    if (to.includes("buyer@")) throw new Error("no such address");
  });
  await expect(pay(order)).rejects.toThrow("no such address");
  await db().update(rateCards).set({ reviewOrderCents: null });
  expect(toAdmin()).toHaveLength(1);
});

test("refunding a job the shop may have reminds us to call, and keeps what went wrong", async () => {
  for (const byHand of [true, false]) {
    const { order } = await newOrder();
    mail.mockRejectedValue(new Error("mail is down"));
    await expect(pay(order)).rejects.toThrow();
    mail.mockReset();
    if (byHand) await startProduction(order.id, ownerId);
    await refundOrder(order.id, ownerId);
    await pay(order); // Too late to confirm, so the note about it stays.
    const notes = (await notesOf(order.id)).map(({ message }) => message).join();
    expect(notes).toContain("call them to stop");
    expect(notes).toContain("confirmation couldn't be emailed");
  }
});

test("a price we changed while the customer was paying is held", async () => {
  const { order } = await newOrder();
  // No request offers this quote any more.
  await db()
    .update(quotes)
    .set({ source: "custom" })
    .where(
      inArray(
        quotes.id,
        db()
          .select({ id: orderItems.quoteId })
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id)),
      ),
    );
  await pay(order);
  expect((await reload(order.id)).status).toBe("in_review");
});

test("a paid customer reaches their order even when no email can be sent", async () => {
  const { order } = await newOrder();
  await db()
    .update(orders)
    .set({ stripeCheckoutSessionId: "cs_paid" })
    .where(eq(orders.id, order.id));
  vi.mocked(stripe).mockReturnValue({
    checkout: { sessions: { retrieve: async () => paidSession(order) } },
  } as unknown as Stripe);
  mail.mockRejectedValue(new Error("mail is down"));
  expect(await closeUnpaidOrders(ownerId)).toBe(order.id);
  expect((await reload(order.id)).status).toBe("paid");
});

test("one admin's bad address doesn't send the others copies", async () => {
  await db().update(rateCards).set({ reviewOrderCents: 1 });
  await db()
    .insert(user)
    .values({ id: "gone", name: "Gone", email: "gone@example.com", role: "admin" });
  const { order } = await newOrder();
  mail.mockImplementation(async ({ to }: Email) => {
    if (to.includes("gone@")) throw new Error("no such address");
  });
  await expect(pay(order)).rejects.toThrow("no such address");
  await expect(pay(order)).rejects.toThrow("no such address");
  await db().update(rateCards).set({ reviewOrderCents: null });
  await db().delete(user).where(eq(user.id, "gone"));
  expect(toAdmin()).toHaveLength(1);
});

test("admins see what's waiting and what's late", async () => {
  await db().update(orders).set({ status: "delivered" });
  const { order } = await newOrder();
  await pay(order);
  expect(await countWaitingOrders()).toEqual({ toReview: 0, toSend: 0, late: 0 });
  await db()
    .update(orders)
    .set({ estimatedShipDate: new Date(Date.now() - 48 * 60 * 60 * 1000) })
    .where(eq(orders.id, order.id));
  expect(await countWaitingOrders()).toEqual({ toReview: 0, toSend: 0, late: 1 });
});

test("order lists come in pages", async () => {
  const { order } = await newOrder();
  const copies = Array.from({ length: 60 }, () => ({
    ownerId,
    contactEmail: order.contactEmail,
    shippingAddress: order.shippingAddress,
    shipping: order.shipping,
    subtotalCents: 100,
    shippingCents: 0,
    taxCents: 0,
    totalCents: 100,
    status: "delivered" as const,
    paidAt: new Date(),
  }));
  await db().insert(orders).values(copies);
  const seen: number[] = [];
  let before: number | undefined;
  do {
    const page = await listOrders(ownerId, before);
    seen.push(...page.orders.map((order) => order.number));
    before = page.older ?? undefined;
  } while (before);
  expect(seen.length).toBeGreaterThan(50);
  expect(seen).toEqual([...new Set(seen)].sort((a, b) => b - a));
});

test("our refund goes to Stripe, and a refusal leaves the order alone", async () => {
  const { order } = await newOrder();
  await pay(order);
  const create = vi.fn().mockRejectedValueOnce(new Error("no balance")).mockResolvedValue({});
  vi.mocked(stripe).mockReturnValue({ refunds: { create } } as unknown as Stripe);
  await expect(refundOrder(order.id, ownerId)).rejects.toThrow("no balance");
  expect((await reload(order.id)).status).toBe("in_production");
  create.mockRejectedValueOnce(
    new Stripe.errors.StripeInvalidRequestError({
      type: "invalid_request_error",
      code: "charge_already_refunded",
    }),
  );
  await refundOrder(order.id, ownerId);
  expect(create.mock.lastCall?.[0]).toEqual({ payment_intent: `pi_${order.id}` });
  expect((await reload(order.id)).status).toBe("refunded");
});

test("ships in several boxes, then arrives", async () => {
  const { order } = await newOrder();
  const box = (trackingNumber: string) =>
    shipOrder(order.id, { carrier: "UPS", trackingNumber }, ownerId);
  expect(await box("1Z1")).toBe(false); // Not paid for yet.
  await pay(order);
  expect(await box("1Z1")).toBe(true);
  expect(await box("1Z1")).toBe(false);
  expect(await box("1Z2")).toBe(true);
  // A mistake can be taken back.
  expect(await box("1Z3")).toBe(true);
  const wrong = (await getOrder(order.id, null, order.accessToken))!.shipments.at(-1)!;
  expect(await removeShipment(order.id, wrong.id, ownerId)).toBe(true);
  expect((await reload(order.id)).status).toBe("shipped");
  expect(await markDelivered(order.id, ownerId)).toBe(true);
  const found = (await getOrder(order.id, null, order.accessToken))!;
  expect(found.order.status).toBe("delivered");
  expect(found.shipments.every((s) => s.deliveredAt)).toBe(true);
});

test("only the owner and the emailed link open an order, without our notes", async () => {
  const { order } = await newOrder();
  await pay(order);
  expect(await getOrder(order.id, null)).toBeNull();
  expect(await getOrder(order.id, null, "wrong")).toBeNull();
  expect(await getOrder("not-an-id", null, order.accessToken)).toBeNull();
  const found = (await getOrder(order.id, null, order.accessToken))!;
  expect(found.isOwner).toBe(false);
  expect(JSON.stringify(found.events)).not.toContain("shop@");
  const all = await db().select().from(orderEvents).where(eq(orderEvents.orderId, order.id));
  expect(all.length).toBeGreaterThan(found.events.length);
});

test("checking out again closes the old payment page, unless it was already paid", async () => {
  const { order: open } = await newOrder();
  const cancelled = { status: "cancelled" as const };
  await db().update(orders).set(cancelled).where(eq(orders.id, open.id));
  const { order: paid } = await newOrder();
  // As when a guest with an open checkout signs in to an account that has one too.
  for (const { id } of [open, paid])
    await db()
      .update(orders)
      .set({ stripeCheckoutSessionId: `cs_${id}`, status: "pending_payment" })
      .where(eq(orders.id, id));
  const expire = vi.fn();
  const retrieve = async (id: string) =>
    id === `cs_${paid.id}` ? paidSession(paid) : { id, status: "open", payment_status: "unpaid" };
  vi.mocked(stripe).mockReturnValue({
    checkout: { sessions: { expire, retrieve } },
  } as unknown as Stripe);

  expect(await closeUnpaidOrders(ownerId)).toBe(paid.id);
  expect(await closeUnpaidOrders(ownerId)).toBeNull();
  expect(expire).toHaveBeenCalledExactlyOnceWith(`cs_${open.id}`);
  expect((await reload(open.id)).status).toBe("cancelled");
  expect((await reload(paid.id)).status).toBe("in_production");
});

test("Stripe is asked for exactly the order's total", async () => {
  const { order } = await newOrder();
  const { items } = (await getOrder(order.id, null, order.accessToken))!;
  const params = checkoutSessionParams(order, items, "cus_1");
  const total = params.line_items!.reduce(
    (sum, line) => sum + line.price_data!.unit_amount! * line.quantity!,
    0,
  );
  expect(total).toBe(order.totalCents);
});
