/** What the forms on an admin's custom quote page send. */
import { z } from "zod";
import { sheetConfigurationSchema, type PartConfiguration } from "@/contracts/configuration";
import { numberText } from "@/features/admin/numbers";

const message = z.string().trim().max(2000, "Keep the message under 2,000 characters");

const answerSchema = z.object({
  stock: z
    .string()
    .regex(/^(sheet|tube):[0-9a-f-]{36}$/, "Choose a material")
    .transform((value) => value.split(":") as ["sheet" | "tube", string]),
  quantity: numberText("Quantity", { min: 1, max: 100_000, integer: true }),
  unitPrice: numberText("Price for one part", { min: 0.01, max: 1_000_000 }),
  productionDays: numberText("Production days", { min: 1, max: 365, integer: true }),
  validDays: numberText("Price valid for", { min: 1, max: 365, integer: true }),
  message,
  /** When the measurements on the page were taken. */
  analyzedAt: z.string(),
});

const bendsSchema = sheetConfigurationSchema.shape.bends.unwrap();

export type Answer = {
  configuration: PartConfiguration;
  quantity: number;
  unitPriceCents: number;
  productionDays: number;
  validDays: number;
  message: string;
  analyzedAt: string;
};

export function parseAnswer(form: FormData): { answer: Answer } | { error: string } {
  const parsed = answerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { stock, unitPrice, ...rest } = parsed.data;
  const [process, stockId] = stock;
  const services = form.getAll("service").map((value) => {
    const serviceId = String(value);
    return { serviceId, optionId: String(form.get(`option:${serviceId}`) ?? "") || null };
  });
  const answer = { ...rest, unitPriceCents: Math.round(unitPrice * 100) };
  if (process === "tube") {
    return { answer: { ...answer, configuration: { process, tubeStockId: stockId, services } } };
  }

  const directions = form.getAll("bendDirection");
  const bends = bendsSchema.safeParse(
    form
      .getAll("bendAngle")
      .map((angle, index) => ({ angleDeg: Number(angle), direction: directions[index] })),
  );
  if (!bends.success)
    return { error: "Every bend needs an angle from 1 to 180 degrees and a direction" };
  return {
    answer: {
      ...answer,
      configuration: {
        process,
        sheetStockId: stockId,
        bends: bends.data.length > 0 ? bends.data : null,
        services,
      },
    },
  };
}

export const declineSchema = z.object({
  message: message.min(1, "Tell the customer why"),
});

export const noteSchema = z.object({
  adminNote: z.string().trim().max(5000, "Keep the note under 5,000 characters"),
});
