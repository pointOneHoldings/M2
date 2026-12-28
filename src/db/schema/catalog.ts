/**
 * What the store sells and what it costs.
 *
 * Materials, stock and services are the stable catalog that saved parts point at. Prices and
 * limits live in rate cards. An active rate card never changes: saving new rates in the admin
 * creates a new card, so every quote can still be explained by the card it was made from.
 * Something with no rate in the active card isn't offered.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { PartKind } from "@/contracts/cad";
import { user } from "./auth";
import { cents, createdAt, dollars, fraction, id, inches, json, time } from "./columns";

export const tubeProfile = pgEnum("tube_profile", ["round", "square", "rect"]);
export const serviceKind = pgEnum("service_kind", ["service", "finish"]);

export const materials = pgTable("materials", {
  /** Readable and permanent, such as `steel-a36`. */
  id: text("id").primaryKey(),
  /** First choice in the configurator, such as `Steel`. */
  category: text("category").notNull(),
  name: text("name").notNull(),
  grade: text("grade").notNull(),
  description: text("description").notNull().default(""),
  densityLbPerCuIn: numeric("density_lb_per_cu_in", {
    precision: 7,
    scale: 5,
    mode: "number",
  }).notNull(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const sheetStock = pgTable(
  "sheet_stock",
  {
    id: id(),
    materialId: text("material_id")
      .notNull()
      .references(() => materials.id),
    thicknessIn: inches("thickness_in").notNull(),
    /** How a customer knows it, such as `1/4 in` or `16 ga`. */
    label: text("label").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    unique("sheet_stock_material_thickness").on(t.materialId, t.thicknessIn),
    check("sheet_stock_thickness_positive", sql`${t.thicknessIn} > 0`),
  ],
);

export const tubeStock = pgTable(
  "tube_stock",
  {
    id: id(),
    materialId: text("material_id")
      .notNull()
      .references(() => materials.id),
    profile: tubeProfile("profile").notNull(),
    /** Outside width: the larger side, or the diameter. */
    widthIn: inches("width_in").notNull(),
    heightIn: inches("height_in").notNull(),
    wallIn: inches("wall_in").notNull(),
    label: text("label").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    unique("tube_stock_material_size").on(t.materialId, t.profile, t.widthIn, t.heightIn, t.wallIn),
    check("tube_stock_width_is_larger", sql`${t.widthIn} >= ${t.heightIn}`),
    check("tube_stock_equal_sides", sql`${t.profile} = 'rect' or ${t.widthIn} = ${t.heightIn}`),
    check("tube_stock_wall_fits", sql`${t.wallIn} > 0 and ${t.wallIn} * 2 < ${t.heightIn}`),
  ],
);

export type ServiceOption = { id: string; name: string; hex?: string };

/** Extras such as deburring and powder coat. Bending isn't one: it comes from the file. */
export const services = pgTable("services", {
  id: text("id").primaryKey(),
  kind: serviceKind("kind").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  partKinds: json<Exclude<PartKind, "unsupported">[]>("part_kinds").notNull(),
  options: json<ServiceOption[]>("options").notNull().default([]),
  /** Selected before the customer chooses, as deburring is. */
  preselected: boolean("preselected").notNull().default(false),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

export type QuantityDiscount = { minQuantity: number; discount: number };

export const rateCards = pgTable(
  "rate_cards",
  {
    id: id(),
    note: text("note").notNull().default(""),
    /** Made-up numbers, still waiting for real ones. The admin warns while this is set. */
    placeholder: boolean("placeholder").notNull().default(false),
    /** The card in force is the latest one whose time has come. Null is a draft. */
    activeFrom: time("active_from"),
    /** Share of the selling price: 0.3 means a $10 cost sells for $14.29. */
    margin: fraction("margin").notNull(),
    /** Multiplies material use: 1.25 bills 25% more sheet than the part covers. */
    wasteFactor: numeric("waste_factor", { precision: 5, scale: 3, mode: "number" }).notNull(),
    minOrderCents: cents("min_order_cents").notNull(),
    /** Orders at or above this wait for an admin before production. */
    reviewOrderCents: cents("review_order_cents"),
    /** Quantities the configurator shows prices for. Include the ones that start a discount. */
    quantityBreaks: json<number[]>("quantity_breaks").notNull().default([1, 2, 10, 50, 100, 1000]),
    quantityDiscounts: json<QuantityDiscount[]>("quantity_discounts").notNull().default([]),
    productionDays: integer("production_days").notNull(),
    /** At most 60: a guest's session, their only way back to a quote, lasts that long. */
    quoteValidDays: integer("quote_valid_days").notNull().default(30),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("rate_cards_active_from_idx").on(t.activeFrom),
    check("rate_cards_margin_range", sql`${t.margin} >= 0 and ${t.margin} < 1`),
    check("rate_cards_waste_range", sql`${t.wasteFactor} >= 1`),
    check("rate_cards_min_order", sql`${t.minOrderCents} >= 0`),
    check("rate_cards_days", sql`${t.productionDays} > 0 and ${t.quoteValidDays} between 1 and 60`),
  ],
);

const rateCardId = () =>
  uuid("rate_card_id")
    .notNull()
    .references(() => rateCards.id, { onDelete: "cascade" });

export const sheetRates = pgTable(
  "sheet_rates",
  {
    rateCardId: rateCardId(),
    sheetStockId: uuid("sheet_stock_id")
      .notNull()
      .references(() => sheetStock.id),
    materialPerSqFt: dollars("material_per_sq_ft").notNull(),
    cutPerIn: dollars("cut_per_in").notNull(),
    cutStart: dollars("cut_start").notNull(),
    setup: dollars("setup").notNull(),
    /** Null means this sheet can't be bent. */
    bendEach: dollars("bend_each"),
    bendSetup: dollars("bend_setup").notNull().default(0),
    /** Largest and smallest flat part, longest side first. */
    maxLengthIn: inches("max_length_in").notNull(),
    maxWidthIn: inches("max_width_in").notNull(),
    minLengthIn: inches("min_length_in").notNull(),
    minWidthIn: inches("min_width_in").notNull(),
    minHoleIn: inches("min_hole_in").notNull(),
    /** Bend limits. All set when `bendEach` is. */
    maxBendLengthIn: inches("max_bend_length_in"),
    /** Degrees from flat, so 90 is an L and 180 a fold. */
    maxBendAngleDeg: numeric("max_bend_angle_deg", { precision: 5, scale: 2, mode: "number" }),
    /** Largest inside radius. Anything rounder is rolled, not bent. */
    maxBendRadiusIn: inches("max_bend_radius_in"),
    /** Both from the bend's centre line on the flat pattern, where the die needs flat metal. */
    minFlangeIn: inches("min_flange_in"),
    minCutoutToBendIn: inches("min_cutout_to_bend_in"),
  },
  (t) => [
    primaryKey({ columns: [t.rateCardId, t.sheetStockId] }),
    check(
      "sheet_rates_not_negative",
      sql`${t.materialPerSqFt} >= 0 and ${t.cutPerIn} >= 0 and ${t.cutStart} >= 0 and ${t.setup} >= 0 and ${t.bendSetup} >= 0 and coalesce(${t.bendEach}, 0) >= 0`,
    ),
    check(
      "sheet_rates_bend_limits",
      sql`${t.bendEach} is null or num_nulls(${t.maxBendLengthIn}, ${t.maxBendAngleDeg}, ${t.maxBendRadiusIn}, ${t.minFlangeIn}, ${t.minCutoutToBendIn}) = 0`,
    ),
    check(
      "sheet_rates_size_order",
      sql`${t.maxLengthIn} >= ${t.maxWidthIn} and ${t.minLengthIn} >= ${t.minWidthIn} and ${t.maxWidthIn} >= ${t.minWidthIn}`,
    ),
  ],
);

export const tubeRates = pgTable(
  "tube_rates",
  {
    rateCardId: rateCardId(),
    tubeStockId: uuid("tube_stock_id")
      .notNull()
      .references(() => tubeStock.id),
    materialPerFt: dollars("material_per_ft").notNull(),
    cutPerIn: dollars("cut_per_in").notNull(),
    cutStart: dollars("cut_start").notNull(),
    setup: dollars("setup").notNull(),
    maxLengthIn: inches("max_length_in").notNull(),
    minLengthIn: inches("min_length_in").notNull(),
    minHoleIn: inches("min_hole_in").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.rateCardId, t.tubeStockId] }),
    check(
      "tube_rates_not_negative",
      sql`${t.materialPerFt} >= 0 and ${t.cutPerIn} >= 0 and ${t.cutStart} >= 0 and ${t.setup} >= 0`,
    ),
    check("tube_rates_size_order", sql`${t.maxLengthIn} >= ${t.minLengthIn}`),
  ],
);

export const serviceRates = pgTable(
  "service_rates",
  {
    rateCardId: rateCardId(),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id),
    setup: dollars("setup").notNull().default(0),
    perPart: dollars("per_part").notNull().default(0),
    /** Charged on both faces of a sheet part, or the outside of a tube. */
    perSqFt: dollars("per_sq_ft").notNull().default(0),
    extraDays: integer("extra_days").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.rateCardId, t.serviceId] }),
    check(
      "service_rates_not_negative",
      sql`${t.setup} >= 0 and ${t.perPart} >= 0 and ${t.perSqFt} >= 0 and ${t.extraDays} >= 0`,
    ),
  ],
);

/** Anything over a method's limits goes to a freight quote. */
export const shippingRates = pgTable(
  "shipping_rates",
  {
    id: id(),
    rateCardId: rateCardId(),
    name: text("name").notNull(),
    carrier: text("carrier").notNull(),
    baseCents: cents("base_cents").notNull(),
    perLbCents: cents("per_lb_cents").notNull(),
    minDays: integer("min_days").notNull(),
    maxDays: integer("max_days").notNull(),
    maxWeightLb: numeric("max_weight_lb", { precision: 8, scale: 2, mode: "number" }).notNull(),
    maxLengthIn: inches("max_length_in").notNull(),
    maxLengthPlusGirthIn: inches("max_length_plus_girth_in").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("shipping_rates_card_idx").on(t.rateCardId),
    check("shipping_rates_not_negative", sql`${t.baseCents} >= 0 and ${t.perLbCents} >= 0`),
    check("shipping_rates_days", sql`${t.minDays} >= 0 and ${t.maxDays} >= ${t.minDays}`),
  ],
);
