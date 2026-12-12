import type { MovementType, Product } from "@/types/inventory";

/** Hard limits used by every form and the offline queue. They mirror supabase/schema.sql. */
export const LIMITS = {
  productName: 100,
  sku: 40,
  barcode: 64,
  categoryName: 80,
  fullName: 100,
  storeName: 100,
  address: 255,
  contact: 20,
  remarks: 255,
  maxStock: 1_000_000,
  maxPrice: 10_000_000,
  passwordMin: 8,
} as const;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._/-]*$/;
const WHOLE_NUMBER = /^\d+$/;
const MONEY = /^\d+(\.\d{1,2})?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const STORE_CODE_PATTERN = /^SCN-[A-HJ-NP-Z2-9]{4}$/;

export type Check<T> = { ok: true; values: T } | { ok: false; error: string; field: string };

const fail = (field: string, error: string) => ({ ok: false as const, field, error });
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

function checkText(value: string, label: string, max: number, required = true): string | null {
  if (!value) return required ? `${label} is required.` : null;
  if (value.length > max) return `${label} must be ${max} characters or fewer.`;
  if (CONTROL_CHARS.test(value)) return `${label} contains invalid characters.`;
  return null;
}

// ---------------------------------------------------------------------------
// Product form
// ---------------------------------------------------------------------------
export interface ProductFormValues {
  product_name: string;
  sku: string;
  barcode: string;
  unit_price: string;
  cost_price: string;
  reorder_level: string;
  category_id: string;
  /** Add form only: opening stock, recorded as a stock-in movement. */
  opening_stock: string;
}

export interface ProductFields {
  product_name: string;
  sku: string | null;
  barcode: string;
  unit_price: number;
  cost_price: number | null;
  reorder_level: number;
  category_id: string | null;
  opening_stock: number;
}

export function validateProductForm(
  form: ProductFormValues,
  existing: Product[] = [],
  currentId?: string
): Check<ProductFields> {
  const product_name = clean(form.product_name);
  const sku = form.sku.trim().toUpperCase();
  const barcode = form.barcode.trim();

  let err = checkText(product_name, "Product name", LIMITS.productName);
  if (err) return fail("product_name", err);

  if (sku) {
    if (sku.length > LIMITS.sku) return fail("sku", `SKU must be ${LIMITS.sku} characters or fewer.`);
    if (!SKU_PATTERN.test(sku))
      return fail("sku", "SKU may only contain letters, numbers, and . _ - / (no spaces).");
  }

  err = checkText(barcode, "Barcode", LIMITS.barcode);
  if (err) return fail("barcode", err);

  const priceRaw = form.unit_price.trim();
  if (!priceRaw) return fail("unit_price", "Price is required.");
  if (!MONEY.test(priceRaw)) return fail("unit_price", "Price must be a positive number with up to 2 decimals.");
  const unit_price = Number(priceRaw);
  if (unit_price > LIMITS.maxPrice)
    return fail("unit_price", `Price can't be more than ₱${LIMITS.maxPrice.toLocaleString("en-US")}.`);

  let cost_price: number | null = null;
  const costRaw = form.cost_price.trim();
  if (costRaw) {
    if (!MONEY.test(costRaw)) return fail("cost_price", "Cost must be a positive number with up to 2 decimals.");
    cost_price = Number(costRaw);
    if (cost_price > LIMITS.maxPrice)
      return fail("cost_price", `Cost can't be more than ₱${LIMITS.maxPrice.toLocaleString("en-US")}.`);
  }

  const reorderRaw = form.reorder_level.trim();
  let reorder_level = 10;
  if (reorderRaw) {
    if (!WHOLE_NUMBER.test(reorderRaw)) return fail("reorder_level", "Reorder level must be a whole number (0 or more).");
    reorder_level = Number(reorderRaw);
    if (reorder_level > LIMITS.maxStock)
      return fail("reorder_level", `Reorder level can't be more than ${LIMITS.maxStock.toLocaleString("en-US")}.`);
  }

  let opening_stock = 0;
  const openingRaw = form.opening_stock.trim();
  if (openingRaw) {
    if (!WHOLE_NUMBER.test(openingRaw)) return fail("opening_stock", "Opening stock must be a whole number (0 or more).");
    opening_stock = Number(openingRaw);
    if (opening_stock > LIMITS.maxStock)
      return fail("opening_stock", `Stock can't be more than ${LIMITS.maxStock.toLocaleString("en-US")}.`);
  }

  const others = existing.filter((p) => p.product_id !== currentId);
  if (sku && others.some((p) => p.sku?.toUpperCase() === sku))
    return fail("sku", `SKU "${sku}" is already used by another product.`);
  if (others.some((p) => p.barcode === barcode))
    return fail("barcode", "That barcode is already assigned to another product.");

  return {
    ok: true,
    values: {
      product_name,
      sku: sku || null,
      barcode,
      unit_price,
      cost_price,
      reorder_level,
      category_id: form.category_id || null,
      opening_stock,
    },
  };
}

// ---------------------------------------------------------------------------
// Stock movements
// ---------------------------------------------------------------------------
export interface MovementInput {
  type: MovementType;
  /** Raw text from the quantity box. For adjustments this is the signed change. */
  quantity: string;
  remarks: string;
  /** Stock currently on hand (incl. pending offline changes), to stop obvious negatives early. */
  current: number;
}

export function validateMovement(input: MovementInput): Check<{ quantity: number; remarks: string | null }> {
  const raw = input.quantity.trim();
  const remarks = input.remarks.trim();
  if (remarks.length > LIMITS.remarks) return fail("remarks", `Remarks must be ${LIMITS.remarks} characters or fewer.`);
  if (CONTROL_CHARS.test(remarks)) return fail("remarks", "Remarks contain invalid characters.");

  if (input.type === "adjustment") {
    if (!/^-?\d+$/.test(raw)) return fail("quantity", "Enter the change as a whole number, e.g. -3 or 5.");
    const q = Number(raw);
    if (q === 0) return fail("quantity", "That's the same as the current stock. Nothing to adjust.");
    if (Math.abs(q) > LIMITS.maxStock) return fail("quantity", "That number is too large.");
    if (input.current + q < 0) return fail("quantity", `Stock can't go below 0 (only ${input.current} in stock).`);
    if (input.current + q > LIMITS.maxStock)
      return fail("quantity", `Stock can't go above ${LIMITS.maxStock.toLocaleString("en-US")}.`);
    if (!remarks) return fail("remarks", "Remarks are required for an adjustment (say why).");
    return { ok: true, values: { quantity: q, remarks } };
  }

  if (!WHOLE_NUMBER.test(raw) || Number(raw) <= 0) return fail("quantity", "Quantity must be a whole number greater than 0.");
  const q = Number(raw);
  if (q > LIMITS.maxStock) return fail("quantity", "That number is too large.");
  if (input.type === "stock_out" && q > input.current)
    return fail("quantity", `Not enough stock: only ${input.current} in stock.`);
  if (input.type === "stock_in" && input.current + q > LIMITS.maxStock)
    return fail("quantity", `Stock can't go above ${LIMITS.maxStock.toLocaleString("en-US")}.`);
  return { ok: true, values: { quantity: q, remarks: remarks || null } };
}

// ---------------------------------------------------------------------------
// Other forms
// ---------------------------------------------------------------------------
export function validateCategoryName(raw: string, existing: string[] = []): Check<{ name: string }> {
  const name = clean(raw);
  const err = checkText(name, "Category name", LIMITS.categoryName);
  if (err) return fail("name", err);
  if (existing.some((e) => e.toLowerCase() === name.toLowerCase()))
    return fail("name", `You already have a category called "${name}".`);
  return { ok: true, values: { name } };
}

export interface StoreFormValues {
  store_name: string;
  address: string;
  contact_number: string;
}

export function validateStoreDetails(form: StoreFormValues): Check<{ store_name: string; address: string | null; contact_number: string | null }> {
  const store_name = clean(form.store_name);
  const address = clean(form.address);
  const contact = form.contact_number.trim();
  let err = checkText(store_name, "Store name", LIMITS.storeName);
  if (err) return fail("store_name", err);
  err = checkText(address, "Address", LIMITS.address, false);
  if (err) return fail("address", err);
  err = checkText(contact, "Contact number", LIMITS.contact, false);
  if (err) return fail("contact_number", err);
  if (contact && !/^[0-9+()\-\s]+$/.test(contact))
    return fail("contact_number", "Contact number may only contain digits, spaces and + - ( ).");
  return { ok: true, values: { store_name, address: address || null, contact_number: contact || null } };
}

export interface CredentialValues {
  full_name?: string;
  email: string;
  password: string;
}

export function validateCredentials(v: CredentialValues, needsName: boolean): Check<{ full_name: string; email: string }> {
  const full_name = clean(v.full_name ?? "");
  if (needsName) {
    const err = checkText(full_name, "Full name", LIMITS.fullName);
    if (err) return fail("full_name", err);
  }
  const email = v.email.trim().toLowerCase();
  if (!email || !EMAIL.test(email) || email.length > 254) return fail("email", "Enter a valid email address.");
  if (!v.password) return fail("password", "Password is required.");
  if (needsName && v.password.length < LIMITS.passwordMin)
    return fail("password", `Password must be at least ${LIMITS.passwordMin} characters.`);
  if (v.password.length > 72) return fail("password", "Password must be 72 characters or fewer.");
  return { ok: true, values: { full_name, email } };
}

export function normalizeStoreCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
interface DbErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

/**
 * supabase-js reports a failed fetch (no internet, DNS, CORS, blocked) as an error with an empty
 * `code`. Real database/API errors always carry a code (23505, 42501, PGRST…, SCxxx).
 */
export function isNetworkError(error: DbErrorLike | null | undefined): boolean {
  return Boolean(error) && !error?.code;
}

/** Turn a Supabase/Postgres/RPC error into something a store clerk can act on. */
export function friendlyDbError(error: DbErrorLike | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  const text = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();

  // Our own RPCs raise readable messages with SQLSTATE SCxxx: show them as they are.
  if (error.code?.startsWith("SC") && error.message) return error.message;

  switch (error.code) {
    case "23505":
      if (text.includes("sku")) return "That SKU is already used by another product.";
      if (text.includes("barcode")) return "That barcode is already assigned to another product.";
      if (text.includes("category")) return "You already have a category with that name.";
      return "Duplicate value: SKU and barcode must each be unique in your store.";
    case "23514":
      return "A value is out of range. Check prices, stock and lengths.";
    case "23502":
      return "A required field is missing.";
    case "23503":
    case "23001":
      return "This can't be deleted because other records depend on it.";
    case "42501":
      return "You don't have permission to do that.";
    case "42P01":
    case "PGRST205":
    case "PGRST202":
    case "42883":
      return "The database isn't set up for this version yet. Run supabase/migrate_v1_to_v2.sql (or schema.sql) in Supabase.";
    case "P0001":
      return error.message || "The request was refused.";
    default:
      break;
  }

  if (text.includes("invalid api key") || text.includes("jwt expired") || text.includes("invalid jwt"))
    return "Your session expired. Please sign in again.";
  if (isNetworkError(error)) return "Can't reach the server. Check your internet connection.";
  return error.message || "Something went wrong. Please try again.";
}

/** Friendly text for Supabase Auth errors (sign in / sign up). */
export function friendlyAuthError(error: { message?: string; status?: number; code?: string } | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  const m = (error.message ?? "").toLowerCase();
  if (m.includes("invalid login credentials")) return "Wrong email or password.";
  if (m.includes("email not confirmed")) return "Please confirm your email first (check your inbox), then sign in.";
  if (m.includes("already registered") || m.includes("already been registered") || error.code === "user_already_exists")
    return "An account with that email already exists. Try signing in.";
  if (m.includes("database error saving new user")) return "Couldn't create the account. Check the store code or store details and try again.";
  if (m.includes("password") && m.includes("characters")) return `Password must be at least ${LIMITS.passwordMin} characters.`;
  if (m.includes("rate limit") || error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (m.includes("failed to fetch") || m.includes("network") || m.includes("fetch")) return "Can't reach the server. Check your internet connection.";
  return error.message || "Something went wrong. Please try again.";
}

export function clampStock(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(LIMITS.maxStock, Math.max(0, Math.trunc(n)));
}
