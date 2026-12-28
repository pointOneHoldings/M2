import { expect, test } from "vitest";
import { testEnv } from "../../tests/test-env";
import { parseEnv } from "./env";

const live = {
  ...testEnv,
  NODE_ENV: "production",
  APP_URL: "https://store.example.com",
  STORAGE_DRIVER: "vercel-blob",
  CAD_READER_URL: "https://cad.example.com",
  CAD_READER_SECRET: "a-real-secret",
  EMAIL_DRIVER: "resend",
  RESEND_API_KEY: "key",
  PAYMENT_DRIVER: "stripe",
  STRIPE_SECRET_KEY: "key",
  STRIPE_WEBHOOK_SECRET: "secret",
  STRIPE_TAX: "on",
  SUPPORT_EMAIL: "help@store.test",
  CRON_SECRET: "a-long-enough-secret",
};

test("accepts a complete production setup, and stand-ins when they are allowed", () => {
  expect(parseEnv(live).STORAGE_DRIVER).toBe("vercel-blob");
  expect(
    parseEnv({ ...testEnv, NODE_ENV: "production", ALLOW_STAND_INS: "true" }).CAD_READER_URL,
  ).toBeUndefined();
});

test.each([
  ["STORAGE_DRIVER", "local"],
  ["ALLOW_STAND_INS", "true"],
  ["EMAIL_DRIVER", "log"],
  ["PAYMENT_DRIVER", "local"],
  ["STRIPE_WEBHOOK_SECRET", ""],
  ["CAD_READER_URL", ""],
  ["SUPPORT_EMAIL", ""],
  ["CRON_SECRET", ""],
  ["APP_URL", "http://localhost:3000"],
  ["AUTH_SECRET", "local-development-only-change-me-please"],
])("refuses to deploy with %s=%s", (key, value) => {
  expect(() => parseEnv({ ...live, [key]: value })).toThrow(key);
});
