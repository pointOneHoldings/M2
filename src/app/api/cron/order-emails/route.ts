import { createHash, timingSafeEqual } from "node:crypto";
import { deliverEmails } from "@/features/orders/outbox";
import { env } from "@/server/env";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Tries failed order emails again while nobody is ordering. A scheduler calls it. */
export async function GET(request: Request) {
  const { CRON_SECRET } = env();
  const given = request.headers.get("authorization") ?? "";
  if (!CRON_SECRET || !timingSafeEqual(digest(given), digest(`Bearer ${CRON_SECRET}`)))
    return new Response("Not found", { status: 404 });
  await deliverEmails();
  return new Response(null, { status: 204 });
}
