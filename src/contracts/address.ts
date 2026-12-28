import { z } from "zod";

/** US only for now: the store ships nationwide. */
export const addressSchema = z.object({
  name: z.string().trim().min(1).max(100),
  company: z.string().trim().max(100).optional(),
  line1: z.string().trim().min(1).max(100),
  line2: z.string().trim().max(100).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().regex(/^[A-Z]{2}$/, "Use the two-letter state code"),
  postalCode: z.string().regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit ZIP code"),
  country: z.literal("US"),
  phone: z.string().trim().max(30).optional(),
});

export type Address = z.infer<typeof addressSchema>;
