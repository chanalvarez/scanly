import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { inventoryReady, newPage, PASSWORD, register, signIn, uniq } from "./helpers";

test.describe.configure({ mode: "serial" });

const id = uniq();
const adminEmail = `admin-${id}@test.dev`;
const staffEmail = `staff-${id}@test.dev`;
const storeName = `Store ${id}`;
let admin: { context: BrowserContext; page: Page };
let staff: { context: BrowserContext; page: Page };
let storeCode = "";
let itemUrl = "";

test.beforeAll(async ({ browser }) => {
  admin = await newPage(browser);
  staff = await newPage(browser);
});
test.afterAll(async () => {
  await admin.context.close();
  await staff.context.close();
});

test("unauthenticated visitors are sent to login and returned after sign-in", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings/);
  await context.close();
});

test("register validation shows friendly errors", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  await page.goto("/register");
  await page.getByRole("button", { name: "Create store & account" }).click();
  await expect(page.getByText("Full name is required.")).toBeVisible();
  await page.getByLabel("Full name").fill("A B");
  await page.getByLabel("Email").fill("nope");
  await page.getByRole("button", { name: "Create store & account" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByLabel("Email").fill("a@b.dev");
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create store & account" }).click();
  await expect(page.getByText("Password must be at least 8 characters.")).toBeVisible();
  // unknown store code
  await page.getByRole("tab", { name: "Join a store" }).click();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Store code").fill("SCN-ZZZZ");
  await page.getByRole("button", { name: "Join store" }).click();
  await expect(page.getByText("That store code doesn't exist")).toBeVisible();
  await page.getByLabel("Store code").fill("bad");
  await page.getByRole("button", { name: "Join store" }).click();
  await expect(page.getByText("Store codes look like SCN-7KQ2")).toBeVisible();
  await context.close();
});

test("admin creates a store and loads sample items", async () => {
  const { page } = admin;
  await register(page, { mode: "create", name: "Ada Admin", email: adminEmail, storeName });
  await expect(page.getByRole("heading", { name: storeName })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("No products yet")).toBeVisible();
  await page.getByRole("button", { name: "Load sample items" }).click();
  await expect(page.getByText("Wireless Mouse")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Laptop Sleeve 14-inch")).toBeVisible();
  // low stock rule is quantity <= reorder level: Mechanical Keyboard (3 <= 5) is low, Wireless Mouse (15) is not
  await page.getByRole("button", { name: /^Low stock/ }).click();
  await expect(page.getByText("Mechanical Keyboard")).toBeVisible();
  await expect(page.getByText("Wireless Mouse")).toBeHidden();
  await page.getByRole("button", { name: /^Low stock/ }).click();
  // category chips
  await page.getByRole("button", { name: "Power", exact: true }).click();
  await expect(page.getByText("Power Bank 10000mAh")).toBeVisible();
  await expect(page.getByText("Wireless Mouse")).toBeHidden();
  await page.getByRole("button", { name: "All", exact: true }).click();
  // search by barcode
  await page.getByPlaceholder(/Search/).fill("2000000001074");
  await expect(page.getByText("Ethernet Cable 5m")).toBeVisible();
  await expect(page.getByText("Wireless Mouse")).toBeHidden();
});

test("admin sees the store code and admin navigation", async () => {
  const { page } = admin;
  await page.getByRole("link", { name: "Manage" }).click();
  await expect(page.getByRole("heading", { name: "Manage" })).toBeVisible();
  await page.getByRole("link", { name: /Team/ }).click();
  const code = page.getByTestId("store-code");
  await expect(code).toHaveText(/^SCN-[A-HJ-NP-Z2-9]{4}$/, { timeout: 15_000 });
  storeCode = (await code.textContent()) ?? "";
  expect(storeCode).toMatch(/^SCN-/);
});

test("staff joins with the store code and gets a restricted UI", async () => {
  const { page } = staff;
  await register(page, { mode: "join", name: "Sam Staff", email: staffEmail, code: storeCode.toLowerCase() });
  await expect(page.getByRole("heading", { name: storeName })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Add product" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Manage" })).toHaveCount(0);
  await expect(page.getByText("Show inactive products")).toHaveCount(0);

  // admin pages are blocked in the UI (and by the database)
  for (const path of ["/team", "/movements", "/reports", "/labels", "/categories"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Admins only" })).toBeVisible();
  }

  // the browser never receives cost_price
  const bodies: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/rest/v1/") && r.request().method() === "GET") bodies.push(await r.text().catch(() => ""));
  });
  await page.goto("/");
  await expect(page.getByText("Wireless Mouse")).toBeVisible({ timeout: 15_000 });
  await page.getByText("Wireless Mouse").click();
  await expect(page.getByRole("heading", { name: "Wireless Mouse" })).toBeVisible();
  expect(bodies.length).toBeGreaterThan(0);
  expect(bodies.join("\n")).not.toContain("cost_price");
  await expect(page.getByTestId("item-barcode").locator("svg")).toBeVisible();
  await expect(page.getByTestId("item-barcode").locator("svg")).toHaveText("PROD-WM-001");
  await expect(page.getByText("Cost", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Edit details/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Adjust stock/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Deactivate item/ })).toHaveCount(0);
  itemUrl = page.url();
});

test("staff can stock in and out; validation stops negative stock", async () => {
  const { page } = staff;
  await page.goto(itemUrl);
  await expect(page.getByRole("heading", { name: "Wireless Mouse" })).toBeVisible();
  await expect(page.getByText("In stock").first()).toBeVisible();
  await page.getByLabel("Quantity", { exact: true }).fill("5");
  await page.getByLabel("Remarks (optional)").fill("sold at counter");
  await page.getByRole("button", { name: "Stock out" }).click();
  await expect(page.getByText("Stock out: now 10")).toBeVisible();
  await expect(page.getByText("sold at counter")).toBeVisible({ timeout: 10_000 });
  await page.getByLabel("Quantity", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Stock out" }).click();
  await expect(page.getByText("Not enough stock: only 10 in stock.")).toBeVisible();
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Stock in" }).click();
  await expect(page.getByText("Stock in: now 12")).toBeVisible();
});

test("admin adds a product with a generated barcode, edits it and adjusts stock", async () => {
  const { page } = admin;
  await page.goto("/");
  await page.getByRole("button", { name: "Add product" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Product name").fill("Test Soda 500ml");
  await dialog.getByLabel("Category").selectOption({ label: "Accessories" });
  await dialog.getByRole("button", { name: "Generate" }).click();
  const barcode = await dialog.getByLabel("Barcode").inputValue();
  expect(barcode).toMatch(/^2\d{12}$/);
  // live barcode preview + warnings
  const preview = dialog.getByTestId("barcode-preview");
  await expect(preview.locator("svg")).toHaveAttribute("aria-label", `Scannable code ${barcode}`);
  await dialog.getByLabel("Barcode").fill("2000000001006"); // 13 digits, wrong check digit
  await expect(dialog.getByText(/EAN-13 check digit is wrong/)).toBeVisible();
  await expect(preview.locator("svg")).toHaveAttribute("aria-label", "Scannable code 2000000001006");
  await dialog.getByLabel("Barcode").fill("caf\u00e9");
  await expect(dialog.getByText(/can't be printed as a barcode/)).toBeVisible();
  await expect(preview.locator("svg")).toHaveCount(0);
  await dialog.getByLabel("Barcode").fill(barcode);
  await expect(dialog.getByText(/check digit is wrong|can't be printed/)).toHaveCount(0);
  await dialog.getByLabel("Price (₱)").fill("35.50");
  await dialog.getByLabel("Cost (₱, optional)").fill("20");
  await dialog.getByLabel("Reorder level").fill("4");
  await dialog.getByLabel("Opening stock").fill("12");
  // validation
  await dialog.getByLabel("Price (₱)").fill("-3");
  await dialog.getByRole("button", { name: "Add product" }).click();
  await expect(dialog.getByText(/Price must be a positive number/)).toBeVisible();
  await dialog.getByLabel("Price (₱)").fill("35.50");
  await dialog.getByLabel("SKU (optional)").fill("soda 1");
  await dialog.getByRole("button", { name: "Add product" }).click();
  await expect(dialog.getByText(/SKU may only contain/)).toBeVisible();
  await dialog.getByLabel("SKU (optional)").fill("soda-500");
  // duplicate barcode (a sample product's)
  await dialog.getByLabel("Barcode").fill("2000000001005");
  await dialog.getByRole("button", { name: "Add product" }).click();
  await expect(dialog.getByText("That barcode is already assigned to another product.")).toBeVisible();
  await dialog.getByLabel("Barcode").fill(barcode);
  await dialog.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByText("Added Test Soda 500ml")).toBeVisible();
  await page.getByText("Test Soda 500ml", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Test Soda 500ml" })).toBeVisible();
  await expect(page.getByText("SODA-500")).toBeVisible();
  await expect(page.getByText("₱35.50").first()).toBeVisible();
  await expect(page.getByText("₱20.00")).toBeVisible(); // cost visible to admin

  // edit
  await expect(page.getByTestId("item-barcode").locator("svg")).toHaveAttribute("aria-label", `Scannable code ${barcode}`);
  await page.getByRole("button", { name: "Edit details" }).click();
  await expect(page.getByTestId("barcode-preview").locator("svg")).toHaveAttribute("aria-label", `Scannable code ${barcode}`);
  await page.getByLabel("Barcode").fill("EDIT-LIVE-1");
  await expect(page.getByTestId("barcode-preview").locator("svg")).toHaveAttribute("aria-label", "Scannable code EDIT-LIVE-1");
  await page.getByLabel("Barcode").fill(barcode);
  await page.getByLabel("Product name").fill("Test Soda 500ml Zero");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Test Soda 500ml Zero" })).toBeVisible();

  // adjustment needs remarks
  await page.getByRole("button", { name: /Adjust stock/ }).click();
  await page.getByLabel("Actual count").fill("9");
  await page.getByRole("button", { name: "Apply adjustment" }).click();
  await expect(page.getByText("Remarks are required for an adjustment")).toBeVisible();
  await page.getByLabel("Reason (required)").fill("recount");
  await page.getByRole("button", { name: "Apply adjustment" }).click();
  await expect(page.getByText("Adjusted: now 9")).toBeVisible();
  await expect(page.getByText("recount")).toBeVisible({ timeout: 10_000 });

  // deactivate hides from staff, reactivate brings back
  await page.getByRole("button", { name: "Deactivate item" }).click();
  await expect(page.getByText("Item deactivated")).toBeVisible();
  await expect(page.getByText("This item is inactive")).toBeVisible();
  await page.getByRole("button", { name: "Reactivate item" }).click();
  await expect(page.getByText("Item reactivated")).toBeVisible();
});

test("admin sees every movement in the audit log and can export CSV", async () => {
  const { page } = admin;
  await page.goto("/movements");
  await expect(page.getByText("sold at counter")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("li").filter({ hasText: "Sam Staff" }).first()).toBeVisible();
  await page.getByLabel("Type").selectOption("adjustment");
  await expect(page.getByText("recount")).toBeVisible();
  await expect(page.getByText("sold at counter")).toBeHidden();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^scanly-movements-.*\.csv$/);
});

test("admin manages categories and reports load", async () => {
  const { page } = admin;
  await page.goto("/categories");
  await page.getByLabel("New category name").fill("Snacks");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Snacks", { exact: true })).toBeVisible();
  await page.getByLabel("New category name").fill("snacks");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/already have a category called/)).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete Snacks" }).click();
  await expect(page.getByText("Category deleted")).toBeVisible();

  await page.goto("/reports");
  await expect(page.getByText("Inventory at retail")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Top movers (last 30 days)")).toBeVisible();
  await expect(page.getByText("Wireless Mouse").first()).toBeVisible({ timeout: 10_000 });
});

test("labels are barcode-only: page, print output and PNG", async () => {
  const { page } = admin;
  await page.goto("/labels");
  const grid = page.getByTestId("label-grid");
  await expect(grid.locator("img").first()).toBeVisible({ timeout: 15_000 });
  expect(await grid.locator("img").count()).toBeGreaterThan(5);
  // no QR / localhost warning any more
  await expect(page.getByText(/NEXT_PUBLIC_APP_URL|won't open on other devices/)).toHaveCount(0);
  // the label image has real pixels (barcode), not a blank canvas
  const dark = await grid.locator("img").first().evaluate((img: HTMLImageElement) => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 80) n++;
    return { ratio: n / (c.width * c.height), w: c.width, h: c.height };
  });
  expect(dark.ratio).toBeGreaterThan(0.05);
  expect([dark.w, dark.h]).toEqual([1200, 720]);
  await page.getByRole("tab", { name: "Pick items" }).click();
  await page.getByLabel("Wireless Mouse").check();
  await page.getByRole("tab", { name: "By category" }).click();
  await page.getByLabel("Category").selectOption({ label: "Power" });
  await expect(page.getByRole("button", { name: /Print 2 labels/ })).toBeVisible({ timeout: 15_000 });

  // item page: label preview
  await page.goto(itemUrl);
  await expect(page.getByRole("img", { name: "Label for Wireless Mouse" })).toBeVisible({ timeout: 15_000 });

  // printing shows only the label: one visible element under <body>, holding one image, on one page
  await page.emulateMedia({ media: "print" });
  const printed = await page.evaluate(() => {
    const visible = Array.from(document.body.children).filter((el) => getComputedStyle(el).display !== "none");
    return { ids: visible.map((el) => el.id), imgs: visible.flatMap((el) => Array.from(el.querySelectorAll("img"))).length, text: visible.map((el) => el.textContent?.trim() ?? "").join("") };
  });
  expect(printed.ids).toEqual(["print-root"]);
  expect(printed.imgs).toBe(1);
  expect(printed.text).not.toContain("Stock");
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length).toBe(1);
  await page.emulateMedia({ media: "screen" });

  // PNG download: right size and sharp bars (no grey anti-aliased edges across a row of bars)
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PNG" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^label-WM-001\.png$/);
  const file = await download.path();
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(file!).greyscale().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([1200, 720]);
  const y = 480; // inside the bars, above the printed number
  let darkPx = 0;
  let greyPx = 0;
  for (let x = 0; x < info.width; x++) {
    const v = data[y * info.width + x];
    if (v < 40) darkPx++;
    else if (v < 215) greyPx++;
  }
  expect(darkPx).toBeGreaterThan(150);
  expect(greyPx).toBeLessThan(10);
});

test("a signed-out deep link returns to the item after sign-in", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  const path = new URL(itemUrl).pathname;
  await page.goto(path);
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email").fill(staffEmail);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(path));
  await expect(page.getByRole("heading", { name: "Wireless Mouse" })).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test("another store's item shows a friendly not-found page", async ({ browser }) => {
  const other = await newPage(browser);
  await register(other.page, { mode: "create", name: "Olive Owner", email: `other-${id}@test.dev`, storeName: `Other ${id}` });
  await expect(other.page.getByRole("heading", { name: `Other ${id}` })).toBeVisible({ timeout: 20_000 });
  await other.page.goto(new URL(itemUrl).pathname);
  await expect(other.page.getByRole("heading", { name: "Item not found in your store" })).toBeVisible({ timeout: 15_000 });
  await other.context.close();
});

test("offline stock changes queue as deltas and sync when back online", async () => {
  const { page, context } = staff;
  await page.goto(itemUrl);
  await expect(page.getByRole("heading", { name: "Wireless Mouse" })).toBeVisible();
  await page.goto("/"); // make sure the cache is warm
  await expect(page.getByText("Wireless Mouse")).toBeVisible({ timeout: 15_000 });
  await page.getByText("Wireless Mouse").click();
  await expect(page.getByRole("heading", { name: "Wireless Mouse" })).toBeVisible();

  await context.setOffline(true);
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Stock out" }).click();
  await expect(page.getByText("Saved offline")).toBeVisible();
  await page.getByLabel("Quantity", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Stock out" }).click();
  // 12 - 3 - 1 = 8 shown from the cache + queue overlay
  await expect(page.locator("p.text-4xl")).toHaveText("8");
  // too much while offline is refused locally
  await page.getByLabel("Quantity", { exact: true }).fill("99");
  await page.getByRole("button", { name: "Stock out" }).click();
  await expect(page.getByText("Not enough stock: only 8 in stock.")).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(/2 changes synced successfully/).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("p.text-4xl")).toHaveText("8");

  // the admin sees the two audited movements
  await admin.page.goto("/movements");
  await expect(admin.page.getByText("Stock out -3 → 9")).toBeVisible({ timeout: 15_000 });
  await expect(admin.page.getByText("Stock out -1 → 8")).toBeVisible();
});

test("admin deactivates staff: they are signed out with a clear message", async () => {
  await admin.page.goto("/team");
  await expect(admin.page.getByText("Sam Staff")).toBeVisible({ timeout: 15_000 });
  admin.page.once("dialog", (d) => void d.accept());
  const card = admin.page.locator("li", { hasText: "Sam Staff" });
  await card.getByRole("button", { name: "Deactivate" }).click();
  await expect(card.getByText("Inactive")).toBeVisible();

  await staff.page.goto("/");
  await expect(staff.page).toHaveURL(/\/login\?reason=deactivated/, { timeout: 20_000 });
  await expect(staff.page.getByText(/Your account has been deactivated/)).toBeVisible();

  // reactivate and they can sign in again
  await card.getByRole("button", { name: "Reactivate" }).click();
  await expect(card.getByText("Inactive")).toBeHidden();
  await signIn(staff.page, staffEmail);
  await expect(staff.page.getByRole("heading", { name: storeName })).toBeVisible({ timeout: 20_000 });
});

test("sign out clears the local copy", async () => {
  const { page } = staff;
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  const counts = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const open = indexedDB.open("scanly");
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(["products", "categories", "queue", "meta"], "readonly");
          const reqs = ["products", "categories", "queue", "meta"].map((s) => tx.objectStore(s).count());
          tx.oncomplete = () => resolve(reqs.map((r) => r.result));
        };
        open.onerror = () => resolve([-1]);
      })
  );
  expect(counts).toEqual([0, 0, 0, 0]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?next=/);
});
