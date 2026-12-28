"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/server/session";
import { sendJob } from "./jobs";
import { markDelivered, removeShipment, startProduction } from "./lifecycle";
import { approve, refundOrder } from "./payments";
import type { ActionResult } from "./action-result";
import { recordShipment, type ShipmentInput } from "./shipping";

const CHANGED = "This order has already moved on. The page now shows where it is.";

async function run(
  orderId: string,
  work: (id: string, adminId: string) => Promise<ActionResult>,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  const id = z.uuid().parse(orderId);
  const result = await work(id, admin.id);
  revalidatePath("/admin/orders", "layout");
  return result;
}

export const approveOrder = async (orderId: string) =>
  run(orderId, async (id, adminId) => ((await approve(id, adminId)) ? null : CHANGED));

export const sendToShop = async (orderId: string, again: boolean) =>
  run(orderId, async (id, actorId) => {
    const result = await sendJob(id, { again: again === true, actorId });
    switch (result) {
      case "sent":
        return null;
      case "failed":
        return "The email couldn't be sent. Try again, or pass the job sheet on yourself.";
      case "no_address":
        return "SHOP_EMAIL isn't set, so pass the job sheet on yourself.";
      case "wrong_status":
        return CHANGED;
    }
  });

export const markInProduction = async (orderId: string) =>
  run(orderId, async (id, adminId) => ((await startProduction(id, adminId)) ? null : CHANGED));

export const addShipment = async (orderId: string, input: ShipmentInput) =>
  run(orderId, (id, adminId) => recordShipment(id, input, adminId));

export const undoShipment = async (orderId: string, shipmentId: string) =>
  run(orderId, async (id, adminId) =>
    (await removeShipment(id, z.uuid().parse(shipmentId), adminId)) ? null : CHANGED,
  );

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
