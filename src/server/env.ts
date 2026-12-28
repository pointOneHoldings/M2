/** The only place that reads process.env. Read lazily, so a build needs no secrets. */
import { z } from "zod";

const DEV_SECRET = "local-development-only";

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: z.url().transform((url) => new URL(url).origin),
    DATABASE_URL: z.string().min(1),
    AUTH_SECRET: z.string().min(32),
    STORAGE_DRIVER: z.enum(["local", "vercel-blob"]),
    LOCAL_STORAGE_DIR: z.string().default(".data/files"),
    CAD_READER_URL: optional.pipe(z.url().optional()),
    CAD_READER_SECRET: optional,
    EMAIL_DRIVER: z.enum(["log", "resend"]),
    EMAIL_FROM: z.string().min(1),
    RESEND_API_KEY: optional,
    PAYMENT_DRIVER: z.enum(["local", "stripe"]),
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,
    STRIPE_TAX: optional.pipe(z.enum(["on", "off"]).optional()),
    SHOP_EMAIL: optional.pipe(z.email().optional()),
    /** Customers and the shop are told to write here. */
    SUPPORT_EMAIL: optional.pipe(z.email().default("support@example.com")),
    CRON_SECRET: optional.pipe(z.string().min(16).optional()),
    /** Only for trying a production build on your own machine. */
    ALLOW_STAND_INS: z.stringbool().default(false),
  })
  .superRefine((env, ctx) => {
    const issue = (key: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [key], message });

    if (env.CAD_READER_URL && !env.CAD_READER_SECRET)
      issue("CAD_READER_SECRET", "Required when CAD_READER_URL is set");
    if (env.EMAIL_DRIVER === "resend" && !env.RESEND_API_KEY)
      issue("RESEND_API_KEY", "Required when EMAIL_DRIVER is resend");
    if (env.PAYMENT_DRIVER === "stripe") {
      if (!env.STRIPE_SECRET_KEY)
        issue("STRIPE_SECRET_KEY", "Required when PAYMENT_DRIVER is stripe");
      if (!env.STRIPE_WEBHOOK_SECRET)
        issue("STRIPE_WEBHOOK_SECRET", "Required when PAYMENT_DRIVER is stripe");
      if (!env.STRIPE_TAX) issue("STRIPE_TAX", "Choose on or off when PAYMENT_DRIVER is stripe");
    }

    // A real deployment must not run on the stand-ins.
    if (env.NODE_ENV !== "production") return;
    if (env.ALLOW_STAND_INS) {
      const { hostname } = new URL(env.APP_URL);
      if (!["localhost", "127.0.0.1"].includes(hostname))
        issue("ALLOW_STAND_INS", "Only works when APP_URL is on localhost");
      return;
    }
    if (!env.APP_URL.startsWith("https://")) issue("APP_URL", "Must use https");
    if (env.AUTH_SECRET.startsWith(DEV_SECRET)) issue("AUTH_SECRET", "Set a secret of your own");
    if (env.CAD_READER_SECRET?.startsWith(DEV_SECRET))
      issue("CAD_READER_SECRET", "Set a secret of your own");
    if (!env.CAD_READER_URL) issue("CAD_READER_URL", "Required: samples would misprice real parts");
    if (env.STORAGE_DRIVER === "local")
      issue("STORAGE_DRIVER", "Local files don't survive a deploy");
    if (env.EMAIL_DRIVER === "log") issue("EMAIL_DRIVER", "Emails would never be sent");
    if (env.SUPPORT_EMAIL.endsWith("@example.com"))
      issue("SUPPORT_EMAIL", "Set an address that you read");
    if (!env.CRON_SECRET) issue("CRON_SECRET", "Required: failed emails would not be tried again");
    if (env.PAYMENT_DRIVER === "local") issue("PAYMENT_DRIVER", "Orders would never be paid for");
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Environment is not set up. See .env.example.\n${problems.join("\n")}`);
}

let cached: Env | undefined;
export const env = () => (cached ??= parseEnv(process.env));
