/** A rate card as the editor holds it: every number is the text someone typed. */
import { z } from "zod";
import { numberText, optionalNumberText } from "../numbers";
import { SERVICE_FIELDS, SHEET_FIELDS, TUBE_FIELDS, type FieldSet } from "./fields";

type RowOutput<F extends FieldSet> = {
  [K in keyof F]: F[K] extends { optional: true } ? number | null : number;
};

/** A row that isn't offered is dropped, whatever its boxes say. */
function rows<F extends FieldSet>(
  key: z.ZodType<string, string>,
  fields: F,
  check?: (row: RowOutput<F>, problem: (field: keyof F, message: string) => void) => void,
) {
  const values = z.object(
    Object.fromEntries(
      Object.entries(fields).map(([name, { label, optional, ...rules }]) => [
        name,
        optional ? optionalNumberText(label, rules) : numberText(label, rules),
      ]),
    ),
  );
  const row = z
    .discriminatedUnion("offered", [
      z.object({ offered: z.literal(false) }),
      z.object({ offered: z.literal(true), values }),
    ])
    .superRefine((input, ctx) => {
      if (!input.offered) return;
      check?.(input.values as RowOutput<F>, (field, message) =>
        ctx.addIssue({ code: "custom", message, path: ["values", String(field)] }),
      );
    })
    .transform((input) => (input.offered ? (input.values as RowOutput<F>) : null));
  return z.record(key, row);
}

const percent = (label: string, max: number, decimals: number) =>
  numberText(label, { max, decimals }).transform((value) => value / 100);
const toCents = (dollars: number) => Math.round(dollars * 100);
const MAX_ORDER = 10_000_000;

export const rateDraftSchema = z
  .object({
    note: z.string().trim().max(200, "Keep the note under 200 characters"),
    placeholder: z.boolean(),
    /** Such as `1, 2, 10`. */
    breaks: z.string().transform((text, ctx) => {
      // `1, 10, 2,500` could mean 2500, or 2 and 500.
      if (/\d,\d{3}(?!\d)/.test(text)) {
        ctx.addIssue({
          code: "custom",
          message: "Put a space after each comma, and write 2,500 as 2500",
        });
        return z.NEVER;
      }
      const parsed = z
        .array(numberText("Each quantity", { min: 1, max: 100_000, decimals: 0 }))
        .max(20, "Show at most 20 quantities")
        .safeParse(text.split(/[\s,]+/).filter(Boolean));
      if (parsed.success) return parsed.data;
      ctx.addIssue({ code: "custom", message: parsed.error.issues[0].message });
      return z.NEVER;
    }),
    margin: percent("Margin", 95, 3),
    waste: percent("Waste allowance", 1000, 1),
    minOrder: numberText("Minimum order", { max: MAX_ORDER, decimals: 2 }).transform(toCents),
    reviewOrder: optionalNumberText("Review orders from", {
      max: MAX_ORDER,
      decimals: 2,
    }).transform((value) => (value === null ? null : toCents(value))),
    productionDays: numberText("Production days", { min: 1, max: 365, decimals: 0 }),
    quoteValidDays: numberText("Prices valid for", { min: 1, max: 60, decimals: 0 }),
    discounts: z
      .array(
        z.object({
          minQuantity: numberText("Quantity", { min: 2, max: 100_000, decimals: 0 }),
          discount: percent("Discount", 95, 3),
        }),
      )
      .max(20),
    sheets: rows(z.uuid(), SHEET_FIELDS, (row, problem) => {
      if (row.maxLengthIn < row.maxWidthIn)
        problem("maxLengthIn", "Max length must be at least the max width");
      if (row.minLengthIn < row.minWidthIn)
        problem("minLengthIn", "Min length must be at least the min width");
      if (row.maxLengthIn < row.minLengthIn)
        problem("maxLengthIn", "Max length must be at least the min length");
      if (row.maxWidthIn < row.minWidthIn)
        problem("maxWidthIn", "Max width must be at least the min width");
      const others = [
        "bendSetup",
        "maxBendLengthIn",
        "maxBendAngleDeg",
        "maxBendRadiusIn",
        "minFlangeIn",
        "minCutoutToBendIn",
      ] as const;
      if (row.bendEach !== null) {
        for (const field of others)
          if (row[field] === null) problem(field, `${SHEET_FIELDS[field].label} is missing`);
      } else if (others.some((field) => row[field] !== null)) {
        problem("bendEach", "Bend is blank, so clear the other bend boxes too, or fill it in");
      }
    }),
    tubes: rows(z.uuid(), TUBE_FIELDS, (row, problem) => {
      if (row.maxLengthIn < row.minLengthIn)
        problem("maxLengthIn", "Max length must be at least the min length");
    }),
    services: rows(z.string().min(1), SERVICE_FIELDS),
    shipping: z
      .array(
        z
          .object({
            name: z.string().trim().min(1, "Give the method a name").max(60),
            carrier: z.string().trim().min(1, "Name the carrier").max(60),
            base: numberText("Base price", { max: 100_000, decimals: 2 }).transform(toCents),
            perLb: numberText("Price per lb", { max: 100_000, decimals: 2 }).transform(toCents),
            minDays: numberText("Fastest days", { max: 365, decimals: 0 }),
            maxDays: numberText("Slowest days", { max: 365, decimals: 0 }),
            maxWeightLb: numberText("Max weight", { max: 100_000, decimals: 2 }),
            maxLengthIn: numberText("Max length", { max: 10_000, decimals: 4 }),
            maxLengthPlusGirthIn: numberText("Max length plus girth", { max: 10_000, decimals: 4 }),
          })
          .refine((method) => method.maxDays >= method.minDays, {
            message: "Slowest days can't be fewer than fastest days",
            path: ["maxDays"],
          }),
      )
      .max(20),
  })
  .superRefine(({ discounts, margin }, ctx) => {
    discounts.forEach(({ minQuantity, discount }, index) => {
      if (discounts.findIndex((other) => other.minQuantity === minQuantity) !== index)
        ctx.addIssue({
          code: "custom",
          message: `There are two discounts for ${minQuantity} parts`,
          path: ["discounts", index, "minQuantity"],
        });
      if (discount > margin)
        ctx.addIssue({
          code: "custom",
          message: "A discount larger than the margin would sell below cost",
          path: ["discounts", index, "discount"],
        });
    });
  });

export type RateDraft = z.input<typeof rateDraftSchema>;
export type ParsedRates = z.output<typeof rateDraftSchema>;

/** Keyed by path, such as `sheets.<stock id>.values.setup`. */
export type DraftErrors = Record<string, string>;

export const draftErrors = (error: z.ZodError): DraftErrors =>
  Object.fromEntries(
    error.issues.toReversed().map((issue) => [issue.path.join("."), issue.message]),
  );
