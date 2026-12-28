import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { anonymous } from "better-auth/plugins";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { siteConfig } from "@/lib/site";
import { sendEmail } from "./email";
import { env } from "./env";
import { moveGuestData } from "./guests";

function createAuth() {
  return betterAuth({
    appName: siteConfig.name,
    baseURL: env().APP_URL,
    secret: env().AUTH_SECRET,
    database: drizzleAdapter(db(), { provider: "pg", schema }),
    advanced: { database: { generateId: false } },
    // In the database because each serverless instance has its own memory.
    rateLimit: { storage: "database" },
    // Longer than quotes last, because a guest's parts can only be reached through the session.
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    user: {
      additionalFields: {
        // input: false stops anyone from setting their own role when they sign up.
        role: {
          type: ["customer", "admin"],
          required: true,
          defaultValue: "customer",
          input: false,
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: `Reset your ${siteConfig.name} password`,
          text: `Open this link to choose a new password. It works for one hour.\n\n${url}\n\nIf you didn't ask for this, you can ignore it.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: `Confirm your email for ${siteConfig.name}`,
          text: `Open this link to confirm your email address.\n\n${url}`,
        });
      },
    },
    plugins: [
      anonymous({
        emailDomainName: "guest.invalid",
        onLinkAccount: ({ anonymousUser, newUser }) =>
          moveGuestData({ guestId: anonymousUser.user.id, userId: newUser.user.id }),
      }),
      nextCookies(), // Must be last: it copies cookies set by the others.
    ],
  });
}

let cached: ReturnType<typeof createAuth> | undefined;
export const auth = () => (cached ??= createAuth());
export type AuthSession = ReturnType<typeof createAuth>["$Infer"]["Session"];
