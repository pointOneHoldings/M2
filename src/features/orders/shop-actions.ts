"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "./action-result";
import { getJob } from "./jobs";
import { recordShipment, type ShipmentInput } from "./shipping";

/** For the shop, whose key is the job sheet's token. */
export async function shipJob(token: string, input: ShipmentInput): Promise<ActionResult> {
  const job = await getJob(z.string().parse(token));
  if (!job) return "This job was cancelled, so please don't ship it.";
  const result = await recordShipment(job.orderId, input);
  revalidatePath(`/jobs/${token}`);
  return result;
}
