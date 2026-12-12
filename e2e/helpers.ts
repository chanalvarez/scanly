import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "correct-horse-1";
export const uniq = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

export async function register(
  page: Page,
  opts: { mode: "create" | "join"; name: string; email: string; storeName?: string; code?: string }
) {
  await page.goto("/register");
  if (opts.mode === "join") await page.getByRole("tab", { name: "Join a store" }).click();
  await page.getByLabel("Full name").fill(opts.name);
  await page.getByLabel("Email").fill(opts.email);
  await page.getByLabel("Password").fill(PASSWORD);
  if (opts.mode === "create") {
    await page.getByLabel("Store name").fill(opts.storeName ?? "Test Store");
    await page.getByRole("button", { name: "Create store & account" }).click();
  } else {
    await page.getByLabel("Store code").fill(opts.code ?? "");
    await page.getByRole("button", { name: "Join store" }).click();
  }
}

export async function signIn(page: Page, email: string, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function newPage(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, permissions: [] });
  const page = await context.newPage();
  return { context, page };
}

/** Wait until the inventory list (not the spinner) is showing. */
export async function inventoryReady(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Inventory", { exact: true }).first()).toBeVisible();
}
