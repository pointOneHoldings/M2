import { getPart, parsePartId } from "@/features/parts/queries";
import { getCurrentUser } from "@/server/session";

/** Pages ask this while a part is being analyzed. */
export async function GET(_request: Request, { params }: RouteContext<"/api/parts/[partId]">) {
  const partId = parsePartId((await params).partId);
  const user = await getCurrentUser();
  const part = partId && user && (await getPart({ partId, ownerId: user.id }));
  if (!part) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(part);
}
