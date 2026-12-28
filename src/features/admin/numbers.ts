/** Numbers as people type them in admin forms: `1,250.50`, `$4`, `30%`. */
import { z } from "zod";

/** `decimals` is what the column keeps. More would be rounded away without a word. */
type NumberRules = { min?: number; max: number; decimals: number };

const NUMBER = /^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/;

function parse(text: string, label: string, rules: NumberRules, ctx: z.RefinementCtx) {
  const { min = 0, max, decimals } = rules;
  const bare = text.replace(/^\$\s*|\s*%$/g, "");
  const value = NUMBER.test(bare) && /\d/.test(bare) ? Number(bare.replaceAll(",", "")) : NaN;
  const inRange = value >= min && value <= max;
  const fits = Number(value.toFixed(decimals)) === value;
  if (inRange && fits) return value;
  if (inRange && decimals > 0) {
    ctx.addIssue({
      code: "custom",
      message: `${label} can have at most ${decimals} decimal ${decimals === 1 ? "place" : "places"}`,
    });
    return z.NEVER;
  }
  const kind = decimals === 0 ? "a whole number" : "a number";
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
