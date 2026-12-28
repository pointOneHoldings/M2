import { expect, test } from "./test";
import { eq } from "drizzle-orm";
import { db, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { addToCartDirectly } from "../cart-fixtures";
import { e2eDatabaseUrl, testEnv } from "../test-env";
import { latestEmail } from "./outbox";

test.beforeAll(async () => {
  Object.assign(process.env, testEnv, { DATABASE_URL: e2eDatabaseUrl });
  await seedCatalog(db());
});
test.afterAll(() => db().$client.end());

test("a guest orders a part, and an admin sees it through to delivery", async ({
  page,
  browser,
}) => {
  const email = `buyer-${Date.now()}@example.com`;
  await page.goto("/cart");
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();

  const guest = await page.request.post("/api/auth/sign-in/anonymous", { data: {} });
  await addToCartDirectly((await guest.json()).user.id, "Base plate", 10);
  await page.goto("/cart");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByRole("heading", { name: "Base plate" })).toBeVisible();

  // Priced again for the new quantity.
  await page.getByLabel("Quantity").fill("12");
  await page.getByLabel("Quantity").press("Enter");
  await expect(page.getByText("$300.00")).toHaveCount(0);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Full name").fill("Sam Rivera");
  await page.getByLabel("Street address").fill("1 Main St");
  await page.getByLabel("City").fill("Austin");
  await page.getByLabel("State").selectOption("TX");
  await page.getByLabel("ZIP code").fill("78701");
  await page.getByRole("button", { name: "Continue to shipping" }).click();
  await expect(page.getByLabel(/UPS Ground/)).toBeChecked();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.getByRole("button", { name: "Pay with a test card" }).click();

  await expect(page.getByRole("heading", { name: /^Order \d+$/ })).toBeVisible();
  await expect(page.getByText("In production. Expected to ship by")).toBeVisible();
  await expect(page.getByRole("link", { name: "Cart", exact: true })).toBeVisible();
  const orderId = new URL(page.url()).pathname.split("/").pop()!;

  // The shop opens the job without an account, and sees no prices.
  const shop = await (await browser.newContext()).newPage();
  const job = await latestEmail("shop@example.com", new RegExp("Job \\d+ is ready"));
  await shop.goto(job.match(/http\S+\/jobs\/\S+/)![0]);
  const download = shop.waitForEvent("download");
  await shop.getByRole("link", { name: "Download Base plate.dxf" }).click();
  expect((await download).suggestedFilename()).toBe("Base plate.dxf");
  await expect(shop.getByText("Mild steel A36, 1/4 in · Deburring")).toBeVisible();
  await expect(shop.getByRole("main")).not.toContainText("$");

  const adminPage = await (await browser.newContext()).newPage();
  const adminEmail = `admin-${Date.now()}@example.com`;
  const signedUp = await adminPage.request.post("/api/auth/sign-up/email", {
    data: { name: "Admin", email: adminEmail, password: "a long password" },
  });
  expect(signedUp.status()).toBe(200);
  expect((await adminPage.goto(`/admin/orders/${orderId}`))?.status()).toBe(404);
  await db().update(user).set({ role: "admin" }).where(eq(user.email, adminEmail));
  await adminPage.goto("/admin/orders");
  await adminPage.getByRole("link", { name: new RegExp(email) }).click();
  // The shop mistypes a number, and an admin takes it back.
  await shop.getByLabel("Tracking number").fill("1Z998");
  await shop.getByRole("button", { name: "Mark as shipped" }).click();
  await expect(shop.getByRole("link", { name: "1Z998" })).toBeVisible();
  await adminPage.reload();
  await adminPage.getByRole("button", { name: "Wrong number, remove it" }).click();
  await expect(adminPage.getByText("Tracking number 1Z998 was a mistake.")).toBeVisible();
  await shop.reload();
  await shop.getByLabel("Tracking number").fill("1Z999");
  await shop.getByRole("button", { name: "Mark as shipped" }).click();
  await expect(shop.getByRole("link", { name: "1Z999" })).toBeVisible();
  await adminPage.reload();
  await adminPage.getByRole("button", { name: "Mark as delivered" }).click();
  await expect(adminPage.getByText("Your parts were delivered.")).toBeVisible();

  // The link in the email works in any browser. The bare address doesn't.
  const shipped = await latestEmail(email, /has shipped/);
  expect((await shop.goto(`/orders/${orderId}`))?.status()).toBe(404);
  await shop.goto(shipped.match(/http\S+token=\S+/)![0]);
  await expect(shop.getByRole("link", { name: "1Z999" })).toBeVisible();
  await expect(shop.getByRole("button", { name: "Order again" })).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: "Order again" }).click();
  await page.getByRole("link", { name: "Go to cart" }).click();
  await expect(page.getByLabel("Quantity")).toHaveValue("12");
  await expect(page.getByLabel("City")).toHaveValue("Austin");
});
