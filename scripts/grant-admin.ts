/** pnpm admin:grant someone@example.com — they need an account first. */
import "./load-env";
import { and, eq } from "drizzle-orm";
import { db, user } from "../src/db";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: pnpm admin:grant someone@example.com");
  process.exit(1);
}
const updated = await db()
  .update(user)
  .set({ role: "admin" })
  .where(and(eq(user.email, email), eq(user.isAnonymous, false)))
  .returning({ id: user.id });
await db().$client.end();
if (updated.length === 0) {
  console.error(`No account uses ${email}. Sign up in the store first.`);
  process.exit(1);
}
console.log(`${email} is now an admin.`);
