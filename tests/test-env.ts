/** Tests use their own database, which is wiped on every run. */
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/m2_test";

export const e2eDatabaseUrl = testDatabaseUrl.replace(/_test$/, "_e2e");

export const testEnv = {
  APP_URL: "http://localhost:3000",
  DATABASE_URL: testDatabaseUrl,
  AUTH_SECRET: "test-secret-that-is-at-least-32-characters",
  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: ".data/test-files",
  CAD_READER_URL: "",
  EMAIL_DRIVER: "log",
  EMAIL_FROM: "test@example.com",
  PAYMENT_DRIVER: "local",
  MACHINETOP_EMAIL: "jobs@machinetop.example",
};
