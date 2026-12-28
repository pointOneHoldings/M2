import { readdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

/** The newest email to this address, from the log driver's outbox. */
async function latestEmail(to: string, subject: RegExp) {
  for (const name of (await readdir(".data/outbox")).sort().reverse()) {
    const text = await readFile(`.data/outbox/${name}`, "utf8");
    if (text.startsWith(`To: ${to}\n`) && subject.test(text)) return text;
  }
  throw new Error(`No email to ${to}`);
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("create an account, sign out, reset the password and sign in", async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;

  await page.goto("/account");
  await expect(page).toHaveURL("/sign-in?next=%2Faccount");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill("Sam Rivera");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("first password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Sam Rivera" })).toBeVisible();

  const adminPage = await page.goto("/admin");
  expect(adminPage?.status()).toBe(404);

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  const link = (await latestEmail(email, /Reset your/)).match(/http\S+/)![0];
  await page.goto(link);
  await page.getByLabel("New password").fill("second password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toContainText("new password is saved");

  await signIn(page, email, "first password");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await signIn(page, email, "second password");
  await expect(page.getByRole("heading", { name: "Sam Rivera" })).toBeVisible();
});
