/** The live price. A route rather than an action, so the browser can drop outdated requests. */
import { z } from "zod";
import { partConfigurationSchema, quantitySchema } from "@/contracts/configuration";
import { saveConfiguration } from "@/features/configurator/queries";
import { parsePartId } from "@/features/parts/queries";
import { priceConfiguration } from "@/features/pricing";
import { getCurrentUser } from "@/server/session";

const bodySchema = z.object({ configuration: partConfigurationSchema, quantity: quantitySchema });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/parts/[partId]/price">,
) {
  const partId = parsePartId((await params).partId);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const user = await getCurrentUser();
  // Also remembers the choices, so the customer can leave and come back.
  const saved =
    partId && user && (await saveConfiguration(partId, user.id, body.data.configuration));
  if (!saved) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(await priceConfiguration({ partId, ownerId: user.id, ...body.data }));
}
