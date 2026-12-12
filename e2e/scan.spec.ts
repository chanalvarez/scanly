import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test, type Browser } from "@playwright/test";
import { newPage, register, uniq } from "./helpers";
import { checkDigit, writeY4m } from "./y4m";

// Camera tests: Chrome's fake camera plays a video that shows a generated EAN-13 barcode.
test.describe.configure({ mode: "serial" });

const id = uniq();
type State = Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;
let adminState: State;
let staffState: State;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scanly-cam-"));
const UNKNOWN_BODY = "200000000999";
const UNKNOWN_EAN = UNKNOWN_BODY + checkDigit(UNKNOWN_BODY);
const KNOWN_EAN = "2000000001074"; // Ethernet Cable 5m (sample data)

async function cameraBrowser(file: string): Promise<Browser> {
  return chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${file}`],
  });
}

async function scanAs(state: State, code: string, baseURL: string | undefined) {
  const file = path.join(dir, `${code}.y4m`);
  await writeY4m(file, code);
  const browser = await cameraBrowser(file);
  const context = await browser.newContext({ baseURL, storageState: state, permissions: ["camera"], viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  await page.goto("/scan");
  return { browser, page };
}

test("setup: admin with sample data and a staff member", async ({ browser }) => {
  const admin = await newPage(browser);
  await register(admin.page, { mode: "create", name: "Cam Admin", email: `cam-${id}@test.dev`, storeName: `Cam ${id}` });
  await expect(admin.page.getByRole("heading", { name: `Cam ${id}` })).toBeVisible({ timeout: 20_000 });
  await admin.page.getByRole("button", { name: "Load sample items" }).click();
  await expect(admin.page.getByText("Wireless Mouse")).toBeVisible({ timeout: 15_000 });
  await admin.page.goto("/team");
  await expect(admin.page.getByTestId("store-code")).toHaveText(/^SCN-/, { timeout: 15_000 });
  const code = (await admin.page.getByTestId("store-code").textContent()) ?? "";
  adminState = await admin.context.storageState();
  await admin.context.close();

  const staff = await newPage(browser);
  await register(staff.page, { mode: "join", name: "Cam Staff", email: `camstaff-${id}@test.dev`, code });
  await expect(staff.page.getByRole("heading", { name: `Cam ${id}` })).toBeVisible({ timeout: 20_000 });
  staffState = await staff.context.storageState();
  await staff.context.close();
});

test("admin: scanning an item's barcode opens its page, where it can be edited", async ({ baseURL }) => {
  const { browser, page } = await scanAs(adminState, KNOWN_EAN, baseURL);
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/, { timeout: 40_000 });
  await expect(page.getByRole("heading", { name: "Ethernet Cable 5m" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("item-barcode").locator("svg")).toHaveText(KNOWN_EAN);
  await expect(page.getByRole("button", { name: "Edit details" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Adjust stock/ })).toBeVisible();
  // it stays on the item page (no second redirect)
  await page.waitForTimeout(2500);
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/);
  await browser.close();
});

test("staff: scanning opens the page with stock actions but no product-edit controls or cost", async ({ baseURL }) => {
  const { browser, page } = await scanAs(staffState, KNOWN_EAN, baseURL);
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/, { timeout: 40_000 });
  await expect(page.getByRole("heading", { name: "Ethernet Cable 5m" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("item-barcode").locator("svg")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stock in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stock out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit details" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Adjust stock/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Deactivate item/ })).toHaveCount(0);
  await expect(page.getByText("Cost", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("barcode-preview")).toHaveCount(0);
  await browser.close();
});

test("admin: an unknown barcode offers to add it with the code prefilled", async ({ baseURL }) => {
  const { browser, page } = await scanAs(adminState, UNKNOWN_EAN, baseURL);
  await expect(page.getByText("Item not found")).toBeVisible({ timeout: 40_000 });
  await expect(page).toHaveURL(/\/scan$/);
  await page.getByRole("button", { name: "Add product with this barcode" }).click();
  await expect(page.getByRole("dialog").getByLabel("Barcode")).toHaveValue(UNKNOWN_EAN, { timeout: 15_000 });
  await browser.close();
});

test("staff: an unknown barcode shows 'Item not found' and no add option", async ({ baseURL }) => {
  const { browser, page } = await scanAs(staffState, UNKNOWN_EAN, baseURL);
  await expect(page.getByText("Item not found")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/Ask an admin to add it/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add product with this barcode" })).toHaveCount(0);
  await expect(page).toHaveURL(/\/scan$/);
  await browser.close();
});
