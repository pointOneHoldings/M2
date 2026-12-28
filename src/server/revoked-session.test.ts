import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db, session } from "@/db";
import { auth } from "./auth";

const password = "correct horse battery";
const call = (path: string, body: object, cookie = "") =>
  auth().handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
      body: JSON.stringify(body),
    }),
  );

/** What a browser would hold after these headers: a later cookie replaces an earlier one. */
function browserCookies(response: Response) {
  const jar = new Map<string, string>();
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
    if (/max-age=0/i.test(line)) jar.delete(name);
    else jar.set(name, value);
  }
  return jar;
}

test("signing in works in a browser that still holds an ended session", async () => {
  const email = "ended-session@example.com";
  const signedUp = await call("/sign-up/email", { name: "Test", email, password });
  const cookie = [...browserCookies(signedUp)].map(([k, v]) => `${k}=${v}`).join("; ");
  const { user } = await signedUp.json();
  await db().delete(session).where(eq(session.userId, user.id));

  const signedIn = await call("/sign-in/email", { email, password }, cookie);
  expect(signedIn.status).toBe(200);
  expect(browserCookies(signedIn).get("better-auth.session_token")).toBeTruthy();
});
