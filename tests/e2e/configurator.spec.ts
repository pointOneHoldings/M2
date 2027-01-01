import { expect, test, type Page } from "./test";

const file = (name: string, text = "sample") => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(text),
});

const upload = (page: Page, ...files: ReturnType<typeof file>[]) =>
  page.getByLabel("Part files").setInputFiles(files);

const card = (page: Page, name: string) => page.getByRole("article", { name });

test("upload a part, configure it and see a live price", async ({ page }) => {
  await page.goto("/");
  await upload(page, file("plate.dxf"), file("notes.txt"));
  await expect(page.getByText("We can read STEP, STP and DXF files.")).toBeVisible();
  await expect(card(page, "plate")).toContainText("12 × 8 in");
  await card(page, "plate").getByRole("link", { name: "Continue" }).click();

  await page.getByRole("button", { name: "Continue to material" }).click();
  await page.getByRole("radio", { name: /Mild steel/ }).check();
  await page.getByText("1/4 in", { exact: true }).click();
  const price = page.getByRole("complementary", { name: "Price" });
  await expect(price).toContainText("each");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "How it's made" })).toBeVisible();
  await page.goForward();
  const single = await price.getByText(/^\$[\d.]+each$/).innerText();
  await price.getByRole("button", { name: "Set quantity to 10", exact: true }).click();
  await expect(price.getByText(/for 10, before shipping/)).toBeVisible();
  await page.reload();
  await expect(price.getByText(/for 10, before shipping/)).toBeVisible();
  expect(await price.getByText(/^\$[\d.]+each$/).innerText()).not.toBe(single);

  await page.getByRole("button", { name: "Continue to services" }).click();
  await page.getByRole("button", { name: "Continue to finishing" }).click();
  await expect(page.getByRole("checkbox", { name: "Deburring" })).toBeChecked();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();

  // The choices are there on the next visit, and when going back to the page.
  await page.goto("/parts");
  await card(page, "plate").getByRole("link", { name: "Continue" }).click();
  await expect(page.getByRole("radio", { name: "1/4 in" })).toBeChecked();
  await page.getByText("3/8 in", { exact: true }).click();
  await page.getByRole("link", { name: "Your parts" }).click();
  await expect(page.getByRole("heading", { name: "Your parts" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("radio", { name: "3/8 in" })).toBeChecked();

  // A part in the cart can still be edited after it's gone from the library.
  await page.getByRole("button", { name: "Continue to services" }).click();
  await page.getByRole("button", { name: "Continue to finishing" }).click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByText("3/8 in")).toBeVisible();
  await page.goto("/parts");
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Nothing here yet")).toBeVisible();
  await page.goto("/cart");
  await page.getByRole("link", { name: "Edit plate" }).click();
  await expect(page.getByRole("radio", { name: "3/8 in" })).toBeChecked();
  await page.getByRole("spinbutton", { name: "Quantity" }).fill("7");
  await page.getByRole("button", { name: "Continue to services" }).click();
  await page.getByRole("button", { name: "Continue to finishing" }).click();
  await page.getByRole("button", { name: "Update cart" }).click();
  await expect(page.getByRole("spinbutton", { name: "Quantity" })).toHaveValue("7");
  await expect(page).toHaveURL("/cart");
  await page.goBack();
  await expect(page.getByRole("button", { name: "Update cart" })).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Quantity" })).toHaveValue("7");
  await page.goto(new URL(page.url()).pathname);
  await expect(page).toHaveURL("/parts");
});

test("steps don't wait for choices to be saved", async ({ page }) => {
  await page.goto("/");
  await upload(page, file("plate.dxf"));
  await card(page, "plate").getByRole("link", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue to material" }).click();
  const savePath = /\/parts\/[^/]+$/;
  let save = () => {};
  const saving = new Promise<void>((resolve) => (save = resolve));
  let held = 0;
  await page.route(savePath, async (route) => {
    if (route.request().method() === "POST") {
      held++;
      await saving;
    }
    await route.continue();
  });

  await page.getByRole("radio", { name: /Mild steel/ }).check();
  await page.getByText("1/4 in", { exact: true }).click();
  await page.getByRole("button", { name: "Continue to services" }).click();
  await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();
  await expect(page).toHaveURL(/step=services/);
  await page.goBack();
  await expect(page.getByRole("radio", { name: "1/4 in" })).toBeChecked();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();
  expect(held).toBe(1);

  const saved = page.waitForResponse((response) => savePath.test(response.url()));
  save();
  await saved;
  await page.getByRole("button", { name: "Continue to finishing" }).click();
  await expect(page.getByRole("checkbox", { name: "Deburring" })).toBeVisible();
  await expect(page).toHaveURL(/step=finish/);
});

test("a tube only offers tube", async ({ page }) => {
  await page.goto("/");
  await upload(page, file("tube.step"));
  await card(page, "tube").getByRole("link", { name: "Continue" }).click();
  await expect(page.getByRole("radio", { name: /Tube cutting/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue to material" }).click();
  await page.getByRole("radio", { name: /Mild steel/ }).check();
  await expect(page.getByRole("radio", { name: /2 × 2 in/ })).toBeChecked();
});

test("a part we can't price asks for a custom quote, and others can't open it", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await upload(page, file("unsupported.step"));
  await card(page, "unsupported").getByRole("link", { name: "Continue" }).click();
  await expect(page.getByText("This part is a solid block")).toBeVisible();

  // Someone with parts of their own.
  const stranger = await browser.newPage();
  await stranger.goto("/");
  await upload(stranger, file("theirs.dxf"));
  await expect(card(stranger, "theirs")).toContainText("Flat part");
  expect((await stranger.goto(page.url()))?.status()).toBe(404);
  await stranger.close();

  await page.getByLabel("Material and thickness").selectOption({ label: "Mild steel A36, 1/4 in" });
  await page.getByLabel("Name").fill("Sam Rivera");
  await page.getByLabel("Email").fill("sam@example.com");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/quotes\//);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("unsupported");
  await page.goBack();
  await expect(page.getByText("You've already asked us about this part.")).toBeVisible();
});

test("rename and remove a part in the library", async ({ page }) => {
  await page.goto("/");
  await upload(page, file("old name.dxf"));
  await expect(card(page, "old name")).toContainText("Flat part");
  await page.goto("/parts");
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Part name").fill("new name");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "new name")).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Nothing here yet")).toBeVisible();
});
