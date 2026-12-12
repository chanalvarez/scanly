import { expect, test } from "@playwright/test";
import { newPage, register, uniq } from "./helpers";

// Service worker + IndexedDB: an item page that was opened once keeps working with no connection.
test("item page and inventory render offline from the cache", async ({ browser }) => {
  const id = uniq();
  const { context, page } = await newPage(browser);
  await register(page, { mode: "create", name: "Off Admin", email: `off-${id}@test.dev`, storeName: `Off ${id}` });
  await expect(page.getByRole("heading", { name: `Off ${id}` })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Load sample items" }).click();
  await page.getByText("Webcam Cover").click();
  await expect(page.getByRole("heading", { name: "Webcam Cover" })).toBeVisible();
  const itemPath = new URL(page.url()).pathname;

  // let the service worker install and take control, then load the item once more so its shell is cached
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Webcam Cover" })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Webcam Cover" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Offline/).first()).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(itemPath);

  // working offline: stock out is queued
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Stock out" }).click();
  await expect(page.getByText("Saved offline")).toBeVisible();
  await context.setOffline(false);
  await context.close();
});
