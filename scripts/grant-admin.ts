/** pnpm admin:grant someone@example.com — they need an account first. */
import "./load-env";
import { and, eq } from "drizzle-orm";
import { db, user } from "../src/db";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: pnpm admin:grant someone@example.com");
  process.exit(1);
}
const [account] = await db()
  .select()
  .from(user)
  .where(and(eq(user.email, email), eq(user.isAnonymous, false)));

// Anyone can sign up with an address they don't own, so only a confirmed one proves who it is.
if (account?.emailVerified) {
  await db().update(user).set({ role: "admin" }).where(eq(user.id, account.id));
  console.log(`${email} is now an admin.`);
} else {
  console.error(
    account
      ? `${email} hasn't been confirmed. Open the link in the confirmation email first.`
      : `No account uses ${email}. Sign up in the store first.`,
  );
  process.exitCode = 1;
}
await db().$client.end();
