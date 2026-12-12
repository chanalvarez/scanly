import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyDbError } from "@/lib/validation";

/**
 * Demo catalogue. The authoritative copy lives in the load_sample_data() function in
 * supabase/schema.sql (keep both in sync). The first five use text barcodes (Code 128);
 * the rest are valid EAN-13 codes from the GS1 "internal use" range (200-299), so they can
 * never collide with a real product.
 */
export const SAMPLE_PRODUCTS = [
  { name: "Wireless Mouse", sku: "WM-001", barcode: "PROD-WM-001", price: 449, qty: 15 },
  { name: "Mechanical Keyboard", sku: "KB-001", barcode: "PROD-KB-001", price: 2499, qty: 3 },
  { name: "USB-C Hub", sku: "HB-001", barcode: "PROD-HB-001", price: 1299, qty: 8 },
  { name: "Monitor Stand", sku: "MS-001", barcode: "PROD-MS-001", price: 899, qty: 1 },
  { name: "Webcam HD", sku: "WC-001", barcode: "PROD-WC-001", price: 1599, qty: 22 },
  { name: "Laptop Sleeve 14-inch", sku: "LS-001", barcode: "2000000001005", price: 599, qty: 22 },
  { name: "HDMI Cable 2m", sku: "HC-001", barcode: "2000000001012", price: 249, qty: 40 },
  { name: "Power Bank 10000mAh", sku: "PB-001", barcode: "2000000001029", price: 1199, qty: 4 },
  { name: "Wireless Earbuds", sku: "EB-001", barcode: "2000000001036", price: 1899, qty: 12 },
  { name: "USB Flash Drive 64GB", sku: "FD-001", barcode: "2000000001043", price: 349, qty: 0 },
  { name: "Laptop Stand", sku: "LT-001", barcode: "2000000001050", price: 749, qty: 7 },
  { name: "Gaming Mouse Pad", sku: "MP-001", barcode: "2000000001067", price: 399, qty: 30 },
  { name: "Ethernet Cable 5m", sku: "EC-001", barcode: "2000000001074", price: 199, qty: 2 },
  { name: "Phone Charger 20W", sku: "PC-001", barcode: "2000000001081", price: 549, qty: 18 },
  { name: "Portable SSD 500GB", sku: "SD-001", barcode: "2000000001098", price: 3499, qty: 6 },
  { name: "Webcam Cover", sku: "WV-001", barcode: "2000000001104", price: 79, qty: 55 },
  { name: "Bluetooth Keyboard", sku: "BK-001", barcode: "2000000001111", price: 1299, qty: 9 },
] as const;

export type LoadSamplesResult = { ok: true; added: number; skipped: number } | { ok: false; error: string };

/** Admin only (enforced in the database): add the sample categories and products that aren't there yet. */
export async function loadSampleItems(): Promise<LoadSamplesResult> {
  if (!isSupabaseConfigured) return { ok: false, error: "Supabase isn't configured yet." };
  if (typeof navigator !== "undefined" && !navigator.onLine)
    return { ok: false, error: "You're offline. Connect to the internet to load sample items." };
  try {
    const { data, error } = await supabase.rpc("load_sample_data");
    if (error) return { ok: false, error: friendlyDbError(error) };
    const r = data as { added: number; skipped: number };
    return { ok: true, added: r.added, skipped: r.skipped };
  } catch {
    return { ok: false, error: "Can't reach the server. Check your internet connection." };
  }
}
