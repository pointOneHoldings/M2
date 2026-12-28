import { z } from "zod";
import { getJobFile } from "@/features/orders/jobs";
import { downloadUrl } from "@/server/files";

/**
 * Passes the file on under the customer's name for it, so the shop can tell a job's files apart.
 * The job sheet keeps working for weeks, unlike a link to storage.
 */
export async function GET(_: Request, { params }: RouteContext<"/jobs/[token]/files/[itemId]">) {
  const { token, itemId } = await params;
  const file = z.uuid().safeParse(itemId).success ? await getJobFile(token, itemId) : null;
  if (!file) return new Response("Not found", { status: 404 });
  const stored = await fetch(await downloadUrl(file), { cache: "no-store" });
  if (!stored.ok) throw new Error(`Storage answered ${stored.status} for job file ${itemId}`);
  return new Response(stored.body, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeRfc5987(file.name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

const encodeRfc5987 = (name: string) =>
  encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
