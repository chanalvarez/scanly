import type { InventoryItem } from "@/types/inventory";

/** Hard limits used by every form and by the offline queue. Keep in sync with supabase/schema.sql. */
export const LIMITS = {
  name: 100,
  sku: 40,
  barcode: 64,
  maxStock: 1_000_000,
  maxPrice: 10_000_000,
} as const;

export interface ItemFormValues {
  name: string;
  sku: string;
  qr_code: string;
  stock_count: string;
  price: string;
}

export interface ItemFields {
  name: string;
  sku: string;
  qr_code: string;
  stock_count: number;
  price: number;
}

export type ValidationResult =
  | { ok: true; values: ItemFields }
  | { ok: false; error: string; field: keyof ItemFormValues };

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._/-]*$/;
const WHOLE_NUMBER = /^\d+$/;
const MONEY = /^\d+(\.\d{1,2})?$/;

/**
 * Validate and normalise the add/edit form.
 * - `existing` + `currentId` enable a local duplicate check (works offline too).
 */
export function validateItemForm(
  form: ItemFormValues,
  existing: InventoryItem[] = [],
  currentId?: string
): ValidationResult {
  const name = form.name.trim().replace(/\s+/g, " ");
  const sku = form.sku.trim().toUpperCase();
  const barcode = form.qr_code.trim();
  const stockRaw = form.stock_count.trim();
  const priceRaw = form.price.trim();

  if (!name) return { ok: false, field: "name", error: "Product name is required." };
  if (name.length > LIMITS.name)
    return { ok: false, field: "name", error: `Product name must be ${LIMITS.name} characters or fewer.` };
  if (CONTROL_CHARS.test(name))
    return { ok: false, field: "name", error: "Product name contains invalid characters." };

  if (!sku) return { ok: false, field: "sku", error: "SKU is required." };
  if (sku.length > LIMITS.sku)
    return { ok: false, field: "sku", error: `SKU must be ${LIMITS.sku} characters or fewer.` };
  if (!SKU_PATTERN.test(sku))
    return {
      ok: false,
      field: "sku",
      error: "SKU may only contain letters, numbers, and . _ - / (no spaces).",
    };

  if (!barcode) return { ok: false, field: "qr_code", error: "Barcode is required." };
  if (barcode.length > LIMITS.barcode)
    return { ok: false, field: "qr_code", error: `Barcode must be ${LIMITS.barcode} characters or fewer.` };
  if (CONTROL_CHARS.test(barcode))
    return { ok: false, field: "qr_code", error: "Barcode contains invalid characters." };

  let stock = 0;
  if (stockRaw !== "") {
    if (!WHOLE_NUMBER.test(stockRaw))
      return { ok: false, field: "stock_count", error: "Stock must be a whole number (0 or more)." };
    stock = Number(stockRaw);
    if (stock > LIMITS.maxStock)
      return {
        ok: false,
        field: "stock_count",
        error: `Stock can't be more than ${LIMITS.maxStock.toLocaleString("en-US")}.`,
      };
  }

  let price = 0;
  if (priceRaw !== "") {
    if (!MONEY.test(priceRaw))
      return { ok: false, field: "price", error: "Price must be a positive number with up to 2 decimals." };
    price = Number(priceRaw);
    if (price > LIMITS.maxPrice)
      return {
        ok: false,
        field: "price",
        error: `Price can't be more than ₱${LIMITS.maxPrice.toLocaleString("en-US")}.`,
      };
  }

  const others = existing.filter((i) => i.id !== currentId);
  if (others.some((i) => i.sku.toUpperCase() === sku))
    return { ok: false, field: "sku", error: `SKU "${sku}" is already used by another product.` };
  if (others.some((i) => i.qr_code === barcode))
    return { ok: false, field: "qr_code", error: "That barcode is already assigned to another product." };

  return { ok: true, values: { name, sku, qr_code: barcode, stock_count: stock, price } };
}

interface DbErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

/**
 * supabase-js reports a failed fetch (no internet, DNS, CORS, blocked) as an error with an empty
 * `code`. Real database/API errors always carry a code (23505, 42501, PGRST…).
 */
export function isNetworkError(error: DbErrorLike | null | undefined): boolean {
  return Boolean(error) && !error?.code;
}

/** Turn a Supabase/Postgres error into something a store clerk can act on. */
export function friendlyDbError(error: DbErrorLike | null | undefined): string {
  if (!error) return "Something went wrong. Please try again.";
  const text = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();

  switch (error.code) {
    case "23505":
      if (text.includes("sku")) return "That SKU is already used by another product.";
      if (text.includes("qr_code")) return "That barcode is already assigned to another product.";
      return "Duplicate value — SKU and barcode must each be unique.";
    case "23514":
      return "A value is out of range. Stock and price can't be negative.";
    case "23502":
      return "A required field is missing.";
    case "42501":
      return "The database refused this action (row-level security). Check the policies in supabase/schema.sql.";
    case "42P01":
    case "PGRST205":
      return "The inventory table doesn't exist yet. Run supabase/schema.sql in your Supabase SQL editor.";
    default:
      break;
  }

  if (text.includes("invalid api key") || text.includes("jwt"))
    return "Supabase rejected the API key. Check NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.";
  if (isNetworkError(error)) return "Can't reach the server. Check your internet connection.";
  return error.message || "Something went wrong. Please try again.";
}

/** Clamp a stock count to the allowed range. */
export function clampStock(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(LIMITS.maxStock, Math.max(0, Math.trunc(n)));
}
