/** A route rather than an action, because actions run one at a time and this takes a while. */
import { z } from "zod";
import { lengthUnitSchema } from "@/contracts/cad";
import { analyzePart } from "@/features/parts/analyze";
import { parsePartId } from "@/features/parts/queries";
import { getCurrentUser } from "@/server/session";

// The CAD reader has 60 seconds, plus time to save the result.
export const maxDuration = 90;

const bodySchema = z.object({ units: lengthUnitSchema.optional() });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/parts/[partId]/analyze">,
) {
  const partId = parsePartId((await params).partId);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const user = await getCurrentUser();
  const part = partId && user && (await analyzePart({ partId, ownerId: user.id, ...body.data }));
  if (!part) return Response.json({ error: "Not found" }, { status: 404 });
  if (part === "not_uploaded")
    return Response.json({ error: "The upload didn't finish. Please try again." }, { status: 409 });
  if (part === "already_quoted")
    return Response.json(
      {
        error:
          "This part already has a price in these units. Upload the file again to change them.",
      },
      { status: 409 },
    );
  return Response.json(part);
}
