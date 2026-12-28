import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../../src/db/schema";
import { seedCatalog } from "../../src/db/seed";
import { e2eDatabaseUrl } from "../test-env";

const db = drizzle(new Pool({ connectionString: e2eDatabaseUrl }), { schema });
const { customQuoteRequests, files, parts, user } = schema;
test.afterAll(() => db.$client.end());

async function emailTo(address: string, subject: string) {
  for (const name of (await readdir(".data/outbox")).sort().reverse()) {
    const text = await readFile(`.data/outbox/${name}`, "utf8");
    if (text.startsWith(`To: ${address}\n`) && text.includes(subject)) return text;
  }
  throw new Error(`No email to ${address}`);
}

/** Makes an account the way a person does, and returns its row. */
async function signUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@example.com`;
  await page.goto("/sign-up?next=%2Faccount");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("a long password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  const [row] = await db.select().from(user).where(eq(user.email, email));
  return row;
}

test("change rates, then answer a custom quote", async ({ page, browser }) => {
  await seedCatalog(db as unknown as Parameters<typeof seedCatalog>[0]);
  const admin = await signUp(page, "Ada");
  await db.update(user).set({ role: "admin" }).where(eq(user.id, admin.id));

  await page.goto("/admin/rates");
  await page.getByLabel("Margin").fill("120");
  await page.getByRole("button", { name: "Save and use these rates" }).click();
  await expect(page.getByText("Nothing was saved")).toBeVisible();
  await page.getByLabel("Margin").fill("40");
  await page.getByLabel("What changed?").fill("Higher margin");
  await page.getByRole("button", { name: "Save and use these rates" }).click();
  await expect(page.getByText("Saved. New prices use these rates")).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByText(/Higher margin, .* 40% margin/)).toBeVisible();

  const customer = await (await browser.newContext()).newPage();
  const { id: ownerId, email } = await signUp(customer, "Sam");
  const { analysis } = JSON.parse(
    readFileSync("contracts/cad-reader/examples/response.unsupported-step.json", "utf8"),
  );
  const [file] = await db
    .insert(files)
    .values({ ownerId, name: "a.step", purpose: "cad", storageKey: ownerId, contentType: "x/y" })
    .returning();
  const [part] = await db
    .insert(parts)
    .values({
      ownerId,
      name: "Odd bracket",
      format: "step",
      sourceFileId: file.id,
      status: "ready",
      analysis,
      analyzedAt: new Date(),
    })
    .returning();
  const [request] = await db
    .insert(customQuoteRequests)
    .values({ ownerId, partId: part.id, quantity: 4, contactName: "Sam", contactEmail: email })
    .returning();

  await customer.goto(`/quotes/${request.id}`);
  await expect(customer.getByText("A person is working out the price")).toBeVisible();

  await page.goto("/admin/quotes");
  await page.getByRole("link", { name: /Odd bracket/ }).click();
  const colleague = await page.context().newPage();
  await colleague.goto(`/admin/quotes/${request.id}`);
  await page.getByLabel("What the price includes").fill("Titanium grade 5, 1/4 in");
  await page.getByLabel("Weight (lb)").fill("2.5");
  for (const side of ["Length", "Width", "Height"]) await page.getByLabel(`${side} (in)`).fill("4");
  await page.getByLabel("Price for one part").fill("25");
  await page.getByRole("button", { name: "Send price" }).click();
  await expect(page.getByText("$25.00 each, $100.00 for 4?")).toBeVisible();
  await page.getByRole("button", { name: "Yes, send it" }).click();
  await expect(page.getByText(`We emailed ${email}`)).toBeVisible();

  expect(await emailTo(email, "Your price for Odd bracket")).toContain(`/quotes/${request.id}`);
  await customer.reload();
  await expect(customer.getByText("$100.00, before shipping and any tax")).toBeVisible();

  // Saving a note refreshes the colleague's page, but what they typed is still about the old one.
  await colleague.getByLabel("Private note").fill("Checked the radius");
  await colleague.getByRole("button", { name: "Save note" }).click();
  await expect(colleague.getByRole("heading", { name: "Price sent" })).toBeVisible();
  await colleague.getByLabel("What the price includes").fill("Steel");
  await colleague.getByLabel("Weight (lb)").fill("1");
  for (const side of ["Length", "Width", "Height"])
    await colleague.getByLabel(`${side} (in)`).fill("4");
  await colleague.getByLabel("Price for one part").fill("10");
  await colleague.getByRole("button", { name: "Send price" }).click();
  await colleague.getByRole("button", { name: "Yes, send it" }).click();
  await expect(colleague.getByText("Something changed since you opened this page")).toBeVisible();

  // The admin who sent the price can send another from the same page.
  await page.getByLabel("Price for one part").fill("30");
  await page.getByRole("button", { name: "Send price" }).click();
  await page.getByRole("button", { name: "Yes, send it" }).click();
  await expect(page.getByText("$30.00 each for 4, $120.00 in total")).toBeVisible();
  await customer.reload();
  await expect(customer.getByText("$120.00, before shipping and any tax")).toBeVisible();

  expect((await customer.goto(`/admin/quotes/${request.id}`))?.status()).toBe(404);
});
