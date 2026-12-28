/** Quotes, carts, custom quotes and orders. */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Address } from "@/contracts/address";
import type { PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration, QuotedConfiguration } from "@/contracts/configuration";
import type { CostBreakdown, PartShipping } from "@/contracts/pricing";
import { user } from "./auth";
import { rateCards } from "./catalog";
import { bigCents, cents, createdAt, id, json, time, updatedAt } from "./columns";
import { parts } from "./parts";

export const quoteSource = pgEnum("quote_source", ["instant", "custom"]);
export const cartStatus = pgEnum("cart_status", ["active", "saved"]);
export const customQuoteStatus = pgEnum("custom_quote_status", [
  "new",
  "in_review",
  "answered",
  "declined",
]);
/** pending_payment → paid, or in_review first for a large order → in_production → shipped → delivered */
export const orderStatus = pgEnum("order_status", [
  "pending_payment",
  "in_review",
  "paid",
  "in_production",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
]);

const ownerId = (name: string) =>
  text(name)
    .notNull()
    .references(() => user.id, { onDelete: "restrict" });

/** One price for one part, configuration and quantity. Never updated: a change is a new quote. */
export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    partId: uuid("part_id")
      .notNull()
      .references(() => parts.id),
    source: quoteSource("source").notNull().default("instant"),
    /** Null only for a custom quote, which a person priced. */
    rateCardId: uuid("rate_card_id").references(() => rateCards.id),
    configuration: json<QuotedConfiguration>("configuration").notNull(),
    /** The measurements that were priced. Null only when we quoted a file we couldn't read. */
    analysis: json<PartAnalysis>("analysis"),
    quantity: integer("quantity").notNull(),
    unitPriceCents: cents("unit_price_cents").notNull(),
    totalCents: bigCents("total_cents").notNull(),
    productionDays: integer("production_days").notNull(),
    /** Shipping agreed in a custom quote, such as freight. Null means use the shipping rates. */
    shippingCents: cents("shipping_cents"),
    unitWeightLb: numeric("unit_weight_lb", { precision: 10, scale: 4, mode: "number" }).notNull(),
    unitSizeIn: json<PartShipping["unitSizeIn"]>("unit_size_in").notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("quotes_part_idx").on(t.partId),
    check("quotes_quantity_positive", sql`${t.quantity} > 0`),
    check(
      "quotes_shipping",
      sql`${t.shippingCents} is null or (${t.source} = 'custom' and ${t.shippingCents} >= 0)`,
    ),
    check("quotes_weight_positive", sql`${t.unitWeightLb} > 0`),
    check("quotes_price_positive", sql`${t.unitPriceCents} > 0`),
    check("quotes_total", sql`${t.totalCents} = ${t.unitPriceCents}::bigint * ${t.quantity}`),
    check("quotes_rate_card", sql`${t.source} = 'custom' or ${t.rateCardId} is not null`),
    check("quotes_analysis", sql`${t.source} = 'custom' or ${t.analysis} is not null`),
    check(
      "quotes_custom_source",
      sql`${t.source} = 'custom' or ${t.configuration}->>'process' <> 'custom'`,
    ),
  ],
);

/** Our cost and margin, kept apart so that reading a quote can't leak them. Admin only. */
export const quoteCosts = pgTable("quote_costs", {
  quoteId: uuid("quote_id")
    .primaryKey()
    .references(() => quotes.id, { onDelete: "cascade" }),
  breakdown: json<CostBreakdown>("breakdown").notNull(),
});

export const carts = pgTable(
  "carts",
  {
    id: id(),
    ownerId: ownerId("owner_id"),
    status: cartStatus("status").notNull().default("active"),
    /** Only for saved carts. */
    name: text("name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("carts_owner_idx").on(t.ownerId),
    uniqueIndex("carts_one_active_per_owner")
      .on(t.ownerId)
      .where(sql`${t.status} = 'active'`),
  ],
);

/** The quote says what and how many. Changing the quantity points the item at a new quote. */
export const cartItems = pgTable(
  "cart_items",
  {
    id: id(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id),
    createdAt: createdAt(),
  },
  (t) => [unique("cart_items_cart_quote").on(t.cartId, t.quoteId)],
);

/** A part the store couldn't price, waiting for a person. */
export const customQuoteRequests = pgTable(
  "custom_quote_requests",
  {
    id: id(),
    ownerId: ownerId("owner_id"),
    partId: uuid("part_id")
      .notNull()
      .references(() => parts.id),
    status: customQuoteStatus("status").notNull().default("new"),
    configuration: json<PartConfiguration>("configuration"),
    quantity: integer("quantity").notNull(),
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    message: text("message").notNull().default(""),
    /** Why it wasn't priced instantly, as shown to the customer. */
    reasons: json<string[]>("reasons").notNull().default([]),
    adminNote: text("admin_note").notNull().default(""),
    /** What we wrote to the customer with the price, or why we declined. They see this. */
    reply: text("reply").notNull().default(""),
    /** The price we offered, ready to add to a cart. */
    quoteId: uuid("quote_id").references(() => quotes.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("custom_quote_requests_owner_idx").on(t.ownerId),
    index("custom_quote_requests_status_idx").on(t.status, t.createdAt),
    check("custom_quote_requests_quantity", sql`${t.quantity} > 0`),
    check(
      "custom_quote_requests_answer",
      sql`${t.status} <> 'answered' or ${t.quoteId} is not null`,
    ),
  ],
);

export const orderNumbers = pgSequence("order_numbers", { startWith: 1001 });

export type ShippingChoice = {
  name: string;
  carrier: string;
  /** Null for shipping agreed in a custom quote. */
  minDays: number | null;
  maxDays: number | null;
};

export const orders = pgTable(
  "orders",
  {
    id: id(),
    number: integer("number")
      .notNull()
      .unique()
      .default(sql`nextval('order_numbers')`),
    ownerId: ownerId("owner_id"),
    status: orderStatus("status").notNull().default("pending_payment"),
    /** Lets a guest open the status page from an email. Treat it as a password. */
    accessToken: text("access_token")
      .notNull()
      .unique()
      .default(sql`replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`),
    /** Opens the shop's job sheet and its files without an account. Treat it as a password. */
    jobToken: text("job_token")
      .notNull()
      .unique()
      .default(sql`replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`),
    contactEmail: text("contact_email").notNull(),
    shippingAddress: json<Address>("shipping_address").notNull(),
    shipping: json<ShippingChoice>("shipping").notNull(),
    poNumber: text("po_number"),
    subtotalCents: bigCents("subtotal_cents").notNull(),
    shippingCents: bigCents("shipping_cents").notNull(),
    taxCents: bigCents("tax_cents").notNull(),
    totalCents: bigCents("total_cents").notNull(),
    stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
    paidAt: time("paid_at"),
    estimatedShipDate: time("estimated_ship_date"),
    /** What Stripe has given back so far. */
    refundedCents: bigCents("refunded_cents").notNull().default(0),
    /** The last refund the bank turned down. */
    failedRefundId: text("failed_refund_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_owner_idx").on(t.ownerId, t.createdAt),
    index("orders_status_idx").on(t.status, t.createdAt),
    check(
      "orders_not_negative",
      sql`${t.subtotalCents} > 0 and ${t.shippingCents} >= 0 and ${t.taxCents} >= 0`,
    ),
    check(
      "orders_total",
      sql`${t.totalCents} = ${t.subtotalCents} + ${t.shippingCents} + ${t.taxCents}`,
    ),
  ],
);

/** Copies what was bought from the quote, not from the part, which may have changed since. */
export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    partId: uuid("part_id")
      .notNull()
      .references(() => parts.id),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id),
    partName: text("part_name").notNull(),
    /** Readable summary, such as `Steel A36, 1/4 in, deburred`. */
    description: text("description").notNull(),
    configuration: json<QuotedConfiguration>("configuration").notNull(),
    /** Null as in the quote. */
    analysis: json<PartAnalysis>("analysis"),
    quantity: integer("quantity").notNull(),
    unitPriceCents: cents("unit_price_cents").notNull(),
    totalCents: bigCents("total_cents").notNull(),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    check("order_items_total", sql`${t.totalCents} = ${t.unitPriceCents}::bigint * ${t.quantity}`),
  ],
);

/** The order's history. Rows marked visible make up the customer's status page. */
/** Keeps rows saved in one transaction in order, which `now()` gives the same time. */
const savedAt = () =>
  time("created_at")
    .notNull()
    .default(sql`clock_timestamp()`);

export const orderEvents = pgTable(
  "order_events",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: orderStatus("status"),
    message: text("message").notNull(),
    visibleToCustomer: boolean("visible_to_customer").notNull().default(false),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: savedAt(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt)],
);

export const shipments = pgTable(
  "shipments",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    carrier: text("carrier").notNull(),
    trackingNumber: text("tracking_number").notNull(),
    shippedAt: time("shipped_at").notNull(),
    deliveredAt: time("delivered_at"),
    createdAt: savedAt(),
  },
  (t) => [index("shipments_order_idx").on(t.orderId)],
);

export const orderEmailKind = pgEnum("order_email_kind", [
  "placed",
  "approved",
  "shipped",
  "refunded",
  "job",
  "stop_job",
  "admins",
]);

/** Emails about an order, sent or still to send. */
export const orderEmails = pgTable(
  "order_emails",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    kind: orderEmailKind("kind").notNull(),
    to: text("to").notNull(),
    subject: text("subject").notNull(),
    text: text("text").notNull(),
    /** When the last try started. */
    triedAt: time("tried_at"),
    sentAt: time("sent_at"),
    /** Why the last try failed. */
    error: text("error"),
    retryUntil: time("retry_until")
      .notNull()
      .default(sql`now() + interval '1 day'`),
    createdAt: savedAt(),
  },
  (t) => [
    index("order_emails_order_idx").on(t.orderId),
    index("order_emails_waiting_idx")
      .on(t.createdAt)
      .where(sql`${t.sentAt} is null`),
  ],
);
