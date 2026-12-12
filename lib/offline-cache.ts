import { pendingDeltas } from "@/lib/offline-queue";
import { idbGet, idbGetAll, idbGetMeta, idbPut, idbReplaceAll, idbSetMeta } from "@/lib/idb";
import type { Category, Product } from "@/types/inventory";

const LAST_SYNCED = "last-synced";

/** Last known copy of the store's products (IndexedDB), so scanning and item pages work offline. */
export async function readCache(): Promise<Product[]> {
  if (typeof window === "undefined") return [];
  return idbGetAll("products");
}

export async function writeCache(products: Product[], categories?: Category[]): Promise<boolean> {
  const ok = await idbReplaceAll("products", products);
  if (categories) await idbReplaceAll("categories", categories);
  if (ok) await idbSetMeta(LAST_SYNCED, new Date().toISOString());
  return ok;
}

export const readCachedCategories = (): Promise<Category[]> =>
  typeof window === "undefined" ? Promise.resolve([]) : idbGetAll("categories");

export async function lastSynced(): Promise<string | null> {
  return (await idbGetMeta<string | null>(LAST_SYNCED)) ?? null;
}

export async function upsertCached(product: Product): Promise<void> {
  await idbPut("products", product);
}

export async function getCachedProduct(id: string): Promise<Product | null> {
  const [hit] = await applyQueue(((p) => (p ? [p] : []))(await idbGet("products", id)));
  return hit ?? null;
}

export async function findCachedByBarcode(code: string): Promise<Product | null> {
  const hit = (await idbGetAll("products")).find((p) => p.barcode === code);
  return hit ? (await applyQueue([hit]))[0] : null;
}

/**
 * Overlay not-yet-synced offline stock changes on top of server data so the UI never shows a stale
 * number. Deltas (not absolute values) are queued, so two offline devices can't overwrite each other.
 */
export async function applyQueue<T extends Product>(products: T[]): Promise<T[]> {
  const deltas = await pendingDeltas();
  if (deltas.size === 0) return products;
  return products.map((p) => {
    const d = deltas.get(p.product_id);
    return d ? { ...p, quantity_on_hand: Math.max(0, p.quantity_on_hand + d) } : p;
  });
}

/** Drop the cached products/categories (keeps the signed-in profile and pending changes). */
export async function clearCache(): Promise<void> {
  await idbReplaceAll("products", []);
  await idbReplaceAll("categories", []);
  await idbSetMeta(LAST_SYNCED, null);
}
