/** Recording what left the shop. We and the shop both can. */
import "server-only";
import { z } from "zod";
import type { ActionResult } from "./action-result";
import { emailCustomer } from "./emails";
import { shipOrder } from "./lifecycle";
import { CARRIERS } from "./status";

const shipmentSchema = z.object({
  carrier: z.enum(CARRIERS),
  trackingNumber: z.string().trim().min(3, "Enter the tracking number").max(60),
});
export type ShipmentInput = z.input<typeof shipmentSchema>;

/** Leave out `actorId` for the shop. */
export async function recordShipment(
  orderId: string,
  input: ShipmentInput,
  actorId?: string,
): Promise<ActionResult> {
  const parsed = shipmentSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0].message;
  if (!(await shipOrder(orderId, parsed.data, actorId)))
    return "That tracking number is already here, or the order isn't in production.";
  await emailCustomer(orderId, "shipped");
  return null;
}
