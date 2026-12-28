/** Stripe sends the customer here after paying. */
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, orders } from "@/db";
import { checkPayment } from "@/features/orders/payments";

export async function GET(request: Request) {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("order"));
  if (!id.success) redirect("/orders");
  const [order] = await db().select().from(orders).where(eq(orders.id, id.data));
  try {
    // Usually the webhook got here first and this changes nothing.
    if (order?.status === "pending_payment") await checkPayment(order);
  } catch (error) {
    console.error(`Could not check the payment for order ${id.data}`, error);
  }
  // That page decides who may see the order.
  redirect(`/orders/${id.data}`);
}
