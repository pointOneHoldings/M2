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
};

test("accepts a complete production setup, and stand-ins on localhost", () => {
  expect(parseEnv(live).STORAGE_DRIVER).toBe("vercel-blob");
  expect(parseEnv({ ...testEnv, NODE_ENV: "production" }).CAD_READER_URL).toBeUndefined();
});

test.each([
  ["STORAGE_DRIVER", "local"],
  ["EMAIL_DRIVER", "log"],
  ["CAD_READER_URL", ""],
  ["APP_URL", "http://store.example.com"],
  ["AUTH_SECRET", "local-development-only-change-me-please"],
])("refuses to deploy with %s=%s", (key, value) => {
  expect(() => parseEnv({ ...live, [key]: value })).toThrow(key);
});
