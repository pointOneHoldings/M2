/** A route rather than an action, because actions run one at a time and this takes a while. */
import { z } from "zod";
import { lengthUnitSchema } from "@/contracts/cad";
import { analyzePart, type AnalysisProblem } from "@/features/parts/analyze";
import { parsePartId } from "@/features/parts/queries";
import { getCurrentUser } from "@/server/session";

// The CAD reader has 60 seconds, plus time to save the result.
export const maxDuration = 90;

const PROBLEMS: Record<AnalysisProblem, { status: number; error: string }> = {
  not_found: { status: 404, error: "Not found" },
  not_uploaded: { status: 409, error: "The upload didn't finish. Please try again." },
  already_quoted: {
    status: 409,
    error: "This part already has a price in these units. Upload the file again to change them.",
  },
  quote_requested: {
    status: 409,
    error: "We're pricing this part in these units. Upload the file again to change them.",
  },
  units_failed: {
    status: 502,
    error: "We couldn't change the units just now, so the size is as it was. Please try again.",
  },
};

const bodySchema = z.object({ units: lengthUnitSchema.optional() });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/parts/[partId]/analyze">,
) {
  const partId = parsePartId((await params).partId);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const user = await getCurrentUser();
  const result =
    partId && user
      ? await analyzePart({ partId, ownerId: user.id, ...body.data })
      : ("not_found" as const);
  if (typeof result === "string") {
    const { status, error } = PROBLEMS[result];
    return Response.json({ error }, { status });
  }
  return Response.json(result);
}
