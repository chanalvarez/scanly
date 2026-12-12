import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test, type Browser } from "@playwright/test";
import { newPage, register, uniq } from "./helpers";
import { checkDigit, writeY4m } from "./y4m";

// Camera tests: Chrome's fake camera plays a video that shows a generated QR / EAN-13 code.
test.describe.configure({ mode: "serial" });

const id = uniq();
let storageState: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;
let productId = "";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scanly-cam-"));
const UNKNOWN_BODY = "200000000999";
const UNKNOWN_EAN = UNKNOWN_BODY + checkDigit(UNKNOWN_BODY);

async function cameraBrowser(file: string): Promise<Browser> {
  return chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${file}`],
  });
}

test("setup: admin with sample data", async ({ browser, baseURL }) => {
  const { context, page } = await newPage(browser);
  await register(page, { mode: "create", name: "Cam Admin", email: `cam-${id}@test.dev`, storeName: `Cam ${id}` });
  await expect(page.getByRole("heading", { name: `Cam ${id}` })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Load sample items" }).click();
  await page.getByText("Wireless Mouse").click();
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/);
  productId = new URL(page.url()).pathname.split("/").pop() ?? "";
  storageState = await context.storageState();
  await context.close();
  expect(baseURL).toBeTruthy();
});

test("scanning a label QR opens that item", async ({ baseURL }) => {
  const file = path.join(dir, "qr.y4m");
  await writeY4m(file, "qr", `${process.env.E2E_APP_URL ?? "http://localhost:3100"}/items/${productId}`);
  const browser = await cameraBrowser(file);
  const context = await browser.newContext({ baseURL, storageState, permissions: ["camera"], viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.goto("/scan");
  await expect(page).toHaveURL(new RegExp(`/items/${productId}$`), { timeout: 40_000 });
  await expect(page.getByRole("heading", { name: "Wireless Mouse" })).toBeVisible({ timeout: 15_000 });
  await browser.close();
});

test("scanning an EAN-13 barcode opens the product card", async ({ baseURL }) => {
  const file = path.join(dir, "ean.y4m");
  await writeY4m(file, "ean13", "2000000001074"); // Ethernet Cable 5m
  const browser = await cameraBrowser(file);
  const context = await browser.newContext({ baseURL, storageState, permissions: ["camera"], viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.goto("/scan");
  await expect(page.getByRole("heading", { name: "Ethernet Cable 5m" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("link", { name: "Open item" })).toBeVisible();
  await expect(page).toHaveURL(/\/scan$/);
  // quick stock out from the card
  await page.getByRole("button", { name: "Stock out" }).click();
  await expect(page.getByText("Stock out: now 1")).toBeVisible();
  await browser.close();
});

test("an unknown barcode offers admins to add it with the code prefilled", async ({ baseURL }) => {
  const file = path.join(dir, "unknown.y4m");
  await writeY4m(file, "ean13", UNKNOWN_EAN);
  const browser = await cameraBrowser(file);
  const context = await browser.newContext({ baseURL, storageState, permissions: ["camera"], viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.goto("/scan");
  await expect(page.getByText("Not in your inventory")).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "Add product with this barcode" }).click();
  await expect(page.getByRole("dialog").getByLabel("Barcode")).toHaveValue(UNKNOWN_EAN, { timeout: 15_000 });
  await browser.close();
});
