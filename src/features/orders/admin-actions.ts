"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/server/session";
import { emailCustomer } from "./emails";
import { sendJob } from "./jobs";
import { markDelivered, shipOrder, startProduction } from "./lifecycle";
import { approve, refundOrder } from "./payments";
import { CARRIERS } from "./status";

/** Null when it worked. */
export type AdminResult = string | null;

const CHANGED = "This order has already moved on. The page now shows where it is.";

async function run(
  orderId: string,
  work: (id: string, adminId: string) => Promise<AdminResult>,
): Promise<AdminResult> {
  const admin = await requireAdmin();
  const id = z.uuid().parse(orderId);
  const result = await work(id, admin.id);
  revalidatePath("/admin/orders", "layout");
  return result;
}

export const approveOrder = async (orderId: string) =>
  run(orderId, async (id, adminId) => ((await approve(id, adminId)) ? null : CHANGED));

export const sendToMachineTop = async (orderId: string, again: boolean) =>
  run(orderId, async (id, actorId) => {
    const result = await sendJob(id, { again: again === true, actorId });
    switch (result) {
      case "sent":
        return null;
      case "failed":
        return "The email couldn't be sent. Try again, or pass the job sheet on yourself.";
      case "no_address":
        return "MACHINETOP_EMAIL isn't set, so pass the job sheet on yourself.";
      case "wrong_status":
        return CHANGED;
    }
  });

export const markInProduction = async (orderId: string) =>
  run(orderId, async (id, adminId) => ((await startProduction(id, adminId)) ? null : CHANGED));

const shipmentSchema = z.object({
  carrier: z.enum(CARRIERS),
  trackingNumber: z.string().trim().min(3, "Enter the tracking number").max(60),
});

export const addShipment = async (orderId: string, input: z.input<typeof shipmentSchema>) =>
  run(orderId, async (id, adminId) => {
    const parsed = shipmentSchema.safeParse(input);
    if (!parsed.success) return parsed.error.issues[0].message;
    if (!(await shipOrder(id, parsed.data, adminId)))
      return "That tracking number is already here, or the order isn't in production.";
    await emailCustomer(id, "shipped");
    return null;
  });

export const confirmDelivery = async (orderId: string) =>
  run(orderId, async (id, adminId) => ((await markDelivered(id, adminId)) ? null : CHANGED));

export const cancelAndRefund = async (orderId: string) =>
  run(orderId, async (id, adminId) => {
    try {
      return (await refundOrder(id, adminId)) ? null : CHANGED;
    } catch (error) {
      console.error(`Could not refund order ${id}`, error);
      return "The refund didn't go through. Check the payment in Stripe before trying again.";
    }
  });
