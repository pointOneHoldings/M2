/** What the customer chose for a part. Quantity is separate: it belongs to a quote. */
import { z } from "zod";

const selectedServiceSchema = z.object({
  serviceId: z.string().min(1),
  /** One of the service's options, such as a powder coat color. */
  optionId: z.string().min(1).nullable(),
});

export const sheetConfigurationSchema = z.object({
  process: z.literal("sheet"),
  sheetStockId: z.uuid(),
  /**
   * The customer's angle and direction for each bend, in the order of `PartAnalysis.bends`.
   * Needed when the file leaves them empty (a DXF); null means use what the file says.
   */
  bends: z
    .array(
      z.object({
        angleDeg: z.number().gt(0).max(180),
        direction: z.enum(["up", "down"]),
      }),
    )
    .nullable(),
  services: z.array(selectedServiceSchema),
});

export const tubeConfigurationSchema = z.object({
  process: z.literal("tube"),
  tubeStockId: z.uuid(),
  services: z.array(selectedServiceSchema),
});

/** What a person quoted, for a part the store can't price. Only admins create these. */
export const customConfigurationSchema = z.object({
  process: z.literal("custom"),
  /** What we agreed to make, for the customer and the shop: material, thickness, finish. */
  description: z.string().trim().min(1).max(1000),
});

/** What a customer can choose in the configurator. */
export const partConfigurationSchema = z.discriminatedUnion("process", [
  sheetConfigurationSchema,
  tubeConfigurationSchema,
]);

export const quantitySchema = z.number().int().min(1).max(100_000);

/** What a quote or order can hold: the customer's choices, or a custom description. */
export const quotedConfigurationSchema = z.discriminatedUnion("process", [
  sheetConfigurationSchema,
  tubeConfigurationSchema,
  customConfigurationSchema,
]);

export type QuotedConfiguration = z.infer<typeof quotedConfigurationSchema>;
export type PartConfiguration = z.infer<typeof partConfigurationSchema>;
export type SelectedService = z.infer<typeof selectedServiceSchema>;
