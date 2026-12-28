/** What the forms on an admin's custom quote page send. */
import { z } from "zod";
import { customConfigurationSchema } from "@/contracts/configuration";
import { numberText, optionalNumberText } from "@/features/admin/numbers";

const reply = z.string().trim().max(2000, "Keep the message under 2,000 characters");
/** Which version of the request and part the admin was looking at. */
const seen = z.string();
/** Measured sizes and weights start with this many. Rounding them away does no harm. */
const MEASURED_DECIMALS = 6;
const side = (label: string) =>
  numberText(label, { min: 0.001, max: 10_000, decimals: MEASURED_DECIMALS });
const toCents = (dollars: number) => Math.round(dollars * 100);

export const answerSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(1, "Say what the price includes")
      .max(
        customConfigurationSchema.shape.description.maxLength ?? 1000,
        "Keep what's included under 1,000 characters",
      ),
    quantity: numberText("Quantity", { min: 1, max: 100_000, decimals: 0 }),
    unitPrice: numberText("Price for one part", { min: 0.01, max: 1_000_000, decimals: 2 }),
    /** Blank uses the shipping rates. */
    shipping: optionalNumberText("Shipping", { max: 1_000_000, decimals: 2 }),
    unitWeightLb: numberText("Weight of one part", {
      min: 0.0001,
      max: 100_000,
      decimals: MEASURED_DECIMALS,
    }),
    length: side("Length"),
    width: side("Width"),
    height: side("Height"),
    productionDays: numberText("Production days", { min: 1, max: 365, decimals: 0 }),
    /** A guest's session, their only way back to the price, lasts 60 days. */
    validDays: numberText("Price valid for", { min: 1, max: 60, decimals: 0 }),
    reply,
    seen,
  })
  .transform(({ unitPrice, shipping, length, width, height, ...answer }) => ({
    ...answer,
    unitPriceCents: toCents(unitPrice),
    shippingCents: shipping === null ? null : toCents(shipping),
    unitSizeIn: [length, width, height].sort((a, b) => b - a) as [number, number, number],
  }));

export type Answer = z.output<typeof answerSchema>;

export const declineSchema = z.object({ reply: reply.min(1, "Tell the customer why"), seen });

export const noteSchema = z.object({
  adminNote: z.string().trim().max(5000, "Keep the note under 5,000 characters"),
});
