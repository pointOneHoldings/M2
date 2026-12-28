/** Who is asking. Call one of these in every page, action and route that touches customer data. */
import "server-only";
import { cookies, headers } from "next/headers";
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

/**
 * The request's headers with its cookies as they are now. `headers()` alone keeps the cookies
 * the request came with, so a guest made during this request would still look like a visitor.
 */
async function currentHeaders() {
  const current = new Headers(await headers());
  const jar = (await cookies()).getAll();
  current.set("cookie", jar.map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join("; "));
  return current;
}

/** Null for a visitor who hasn't uploaded anything or signed in. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Read the request before anything else, so a build never tries to render these pages.
  const current = await currentHeaders();
  const session = await auth().api.getSession({
    headers: current,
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
 * Calls within one request share a guest. Separate requests sent at the same time can't: each
 * makes its own, and the browser keeps only the last. Start all of a drop's uploads in one.
 */
export async function getOrCreateOwnerId(): Promise<string> {
  const request = await headers();
  const pending = owners.get(request) ?? findOrCreateOwner();
  owners.set(request, pending);
  return pending;
}

const owners = new WeakMap<object, Promise<string>>();

async function findOrCreateOwner() {
  const user = await getCurrentUser();
  if (user) return user.id;
  const guest = await auth().api.signInAnonymous({ headers: await currentHeaders() });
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
