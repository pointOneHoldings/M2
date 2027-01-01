import { getPreviewFile, parsePartId } from "@/features/parts/queries";
import { downloadUrl } from "@/server/files";
import { getCurrentUser, needsFreshSignIn } from "@/server/session";

/** Sends the part's owner, or an admin, to a short-lived link to the picture. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/parts/[partId]/preview/[kind]">,
) {
  const { partId: rawId, kind } = await params;
  const partId = parsePartId(rawId);
  const user = await getCurrentUser();
  if (!partId || !user || (kind !== "glb" && kind !== "svg"))
    return Response.json({ error: "Not found" }, { status: 404 });
  const ownerId = user.isAdmin && !needsFreshSignIn(user) ? null : user.id;
  const file = await getPreviewFile({ partId, kind, ownerId });
  if (!file) return Response.json({ error: "Not found" }, { status: 404 });
  return new Response(null, {
    status: 302,
    headers: { location: await downloadUrl(file), "cache-control": "private, max-age=600" },
  });
}
