/** Numbers as people type them in admin forms: `1,250.50`, `$4`, `30%`. */
import { z } from "zod";

type NumberRules = { min?: number; max: number; integer?: boolean };

const NUMBER = /^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/;

function parse(text: string, label: string, rules: NumberRules, ctx: z.RefinementCtx) {
  const { min = 0, max, integer } = rules;
  const bare = text.replace(/^\$\s*|\s*%$/g, "");
  const value = NUMBER.test(bare) && /\d/.test(bare) ? Number(bare.replaceAll(",", "")) : NaN;
  if (value >= min && value <= max && (!integer || Number.isInteger(value))) return value;
  const kind = integer ? "a whole number" : "a number";
  ctx.addIssue({
    code: "custom",
    message: `${label} must be ${kind} from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}`,
  });
  return z.NEVER;
}

export const numberText = (label: string, rules: NumberRules) =>
  z
    .string()
    .trim()
    .transform((text, ctx) => parse(text, label, rules, ctx));

/** Blank means null. */
export const optionalNumberText = (label: string, rules: NumberRules) =>
  z
    .string()
    .trim()
    .transform((text, ctx) => (text === "" ? null : parse(text, label, rules, ctx)));

/** Drops floating point noise, so 0.3 × 100 shows as 30. */
export const show = (value: number | null) =>
  value === null ? "" : String(Number(value.toFixed(6)));

export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

const dates = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/New_York",
});
export const day = (date: Date) => dates.format(date);
