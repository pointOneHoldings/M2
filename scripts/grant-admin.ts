/** pnpm admin:grant someone@example.com. They need an account first. */
import "./load-env";
import { db } from "../src/db";
import { grantAdmin } from "../src/server/admins";

const email = process.argv[2];
if (!email) {
  console.error("Usage: pnpm admin:grant someone@example.com");
  process.exit(1);
}
if (await grantAdmin(email)) {
  console.log(`${email} is now an admin. Their old password no longer works:`);
  console.log("they should choose a new one with Forgot password on the sign-in page.");
} else {
  console.error(`No account uses ${email}. Sign up in the store first.`);
  process.exitCode = 1;
}
await db().$client.end();
