import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyDbError } from "@/lib/validation";
import type { InventoryItem, NewInventoryItem } from "@/types/inventory";

/**
 * Demo products. Keep in sync with supabase/seed.sql.
 * The first five use text barcodes (Code 128 / QR); the rest are valid EAN-13 codes from the
 * GS1 "internal use" range (200–299), so they can never collide with a real product.
 */
export const SAMPLE_ITEMS: NewInventoryItem[] = [
  { name: "Wireless Mouse", sku: "WM-001", qr_code: "PROD-WM-001", stock_count: 15, price: 449 },
  { name: "Mechanical Keyboard", sku: "KB-001", qr_code: "PROD-KB-001", stock_count: 3, price: 2499 },
  { name: "USB-C Hub", sku: "HB-001", qr_code: "PROD-HB-001", stock_count: 8, price: 1299 },
  { name: "Monitor Stand", sku: "MS-001", qr_code: "PROD-MS-001", stock_count: 1, price: 899 },
  { name: "Webcam HD", sku: "WC-001", qr_code: "PROD-WC-001", stock_count: 22, price: 1599 },
  { name: "Laptop Sleeve 14-inch", sku: "LS-001", qr_code: "2000000001005", stock_count: 22, price: 599 },
  { name: "HDMI Cable 2m", sku: "HC-001", qr_code: "2000000001012", stock_count: 40, price: 249 },
  { name: "Power Bank 10000mAh", sku: "PB-001", qr_code: "2000000001029", stock_count: 4, price: 1199 },
  { name: "Wireless Earbuds", sku: "EB-001", qr_code: "2000000001036", stock_count: 12, price: 1899 },
  { name: "USB Flash Drive 64GB", sku: "FD-001", qr_code: "2000000001043", stock_count: 0, price: 349 },
  { name: "Laptop Stand", sku: "LT-001", qr_code: "2000000001050", stock_count: 7, price: 749 },
  { name: "Gaming Mouse Pad", sku: "MP-001", qr_code: "2000000001067", stock_count: 30, price: 399 },
  { name: "Ethernet Cable 5m", sku: "EC-001", qr_code: "2000000001074", stock_count: 2, price: 199 },
  { name: "Phone Charger 20W", sku: "PC-001", qr_code: "2000000001081", stock_count: 18, price: 549 },
  { name: "Portable SSD 500GB", sku: "SD-001", qr_code: "2000000001098", stock_count: 6, price: 3499 },
  { name: "Webcam Cover", sku: "WV-001", qr_code: "2000000001104", stock_count: 55, price: 79 },
  { name: "Bluetooth Keyboard", sku: "BK-001", qr_code: "2000000001111", stock_count: 9, price: 1299 },
];

export type LoadSamplesResult =
  | { ok: true; added: InventoryItem[]; skipped: number }
  | { ok: false; error: string };

/**
 * Insert the sample products that aren't in the database yet. Safe to run repeatedly:
 * anything whose SKU or barcode already exists is skipped instead of causing an error.
 */
export async function loadSampleItems(): Promise<LoadSamplesResult> {
  if (!isSupabaseConfigured) return { ok: false, error: "Supabase isn't configured yet." };
  if (typeof navigator !== "undefined" && !navigator.onLine)
    return { ok: false, error: "You're offline. Connect to the internet to load sample items." };

  const { data: existing, error: readError } = await supabase.from("inventory").select("sku, qr_code");
  if (readError) return { ok: false, error: friendlyDbError(readError) };

  const rows = (existing ?? []) as { sku: string; qr_code: string }[];
  const skus = new Set(rows.map((r) => r.sku.toUpperCase()));
  const codes = new Set(rows.map((r) => r.qr_code));
  const fresh = SAMPLE_ITEMS.filter((i) => !skus.has(i.sku) && !codes.has(i.qr_code));

  if (fresh.length === 0) return { ok: true, added: [], skipped: SAMPLE_ITEMS.length };

  const { data, error } = await supabase.from("inventory").insert(fresh).select();
  if (error) return { ok: false, error: friendlyDbError(error) };

  return {
    ok: true,
    added: (data ?? []) as InventoryItem[],
    skipped: SAMPLE_ITEMS.length - fresh.length,
  };
}
