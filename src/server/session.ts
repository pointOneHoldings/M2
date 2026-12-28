/** Who is asking. Call one of these in every page, action and route that touches customer data. */
import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  isGuest: boolean;
  isAdmin: boolean;
  signedInAt: Date;
};

const ADMIN_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export const needsFreshSignIn = (user: CurrentUser) =>
  user.isAdmin && Date.now() - user.signedInAt.getTime() > ADMIN_SESSION_MS;

/** Null for a visitor who hasn't uploaded anything or signed in. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Read the request before anything else, so a build never tries to render these pages.
  const requestHeaders = await headers();
  const session = await auth().api.getSession({
    headers: requestHeaders,
    // Pages can't set cookies, so renewing here would extend the session but not its cookie.
    // KeepSignedIn does it from the browser.
    query: { disableRefresh: true },
  });
  if (!session) return null;
  const { id, name, email, isAnonymous, role } = session.user;
  return {
    id,
    name,
    email,
    isGuest: Boolean(isAnonymous),
    isAdmin: role === "admin" && !isAnonymous,
    signedInAt: session.session.createdAt,
  };
});

/**
 * The visitor's id, making them a guest if they're new. Use it where a visitor first creates
 * something, such as an upload. It sets a cookie, so call it from an action or route handler.
 *
 * Don't let a page call it several times at once: each request without a cookie makes another
 * guest, and the browser keeps only the last. Start all of a drop's uploads in one request.
 */
export async function getOrCreateOwnerId(): Promise<string> {
  const user = await getCurrentUser();
  if (user) return user.id;
  const guest = await auth().api.signInAnonymous({ headers: await headers() });
  if (!guest) throw new Error("Could not start a guest session");
  return guest.user.id;
}

/** For pages that need an account: guests and visitors go to sign in, then come back. */
export async function requireAccount(returnTo: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || user.isGuest) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  return user;
}

/**
 * Everyone else sees a 404, so the admin area doesn't give itself away. Sessions last long
 * enough for guests to keep their parts, so admins sign in again after a week.
 */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user?.isAdmin) notFound();
  if (needsFreshSignIn(user)) redirect("/sign-in?next=/admin");
  return user;
}
