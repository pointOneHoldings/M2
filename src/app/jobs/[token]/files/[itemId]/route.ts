import { z } from "zod";
import { getJobFile } from "@/features/orders/jobs";
import { downloadUrl } from "@/server/files";

/** The job sheet keeps working for weeks, so each click gets a fresh short-lived link. */
export async function GET(_: Request, { params }: RouteContext<"/jobs/[token]/files/[itemId]">) {
  const { token, itemId } = await params;
  const file = z.uuid().safeParse(itemId).success ? await getJobFile(token, itemId) : null;
  if (!file) return new Response("Not found", { status: 404 });
  return Response.redirect(await downloadUrl(file), 307);
}
