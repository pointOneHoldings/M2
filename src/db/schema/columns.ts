import { bigint, integer, jsonb, numeric, timestamp, uuid } from "drizzle-orm/pg-core";

export const id = () => uuid("id").primaryKey().defaultRandom();
export const time = (name: string) => timestamp(name, { withTimezone: true });
export const createdAt = () => time("created_at").notNull().defaultNow();
export const updatedAt = () =>
  time("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Customer-facing money. */
export const cents = (name: string) => integer(name);
/** Totals, which can pass the $21 million an integer holds. */
export const bigCents = (name: string) => bigint(name, { mode: "number" });
/** Shop rates, which are often fractions of a cent. */
export const dollars = (name: string) => numeric(name, { precision: 12, scale: 5, mode: "number" });
export const inches = (name: string) => numeric(name, { precision: 9, scale: 4, mode: "number" });
export const fraction = (name: string) => numeric(name, { precision: 6, scale: 5, mode: "number" });

/** jsonb whose shape is a contract type. Validate with the contract's schema before writing. */
export const json = <T>(name: string) => jsonb(name).$type<T>();
