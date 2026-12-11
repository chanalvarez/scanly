import { getQueue } from "@/lib/offline-queue";
import type { InventoryItem } from "@/types/inventory";

export const CACHE_KEY = "scanly-offline-inventory";
export const LAST_SYNCED_KEY = "scanly-last-synced";

function isItem(value: unknown): value is InventoryItem {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    typeof v.sku === "string" &&
    typeof v.qr_code === "string" &&
    typeof v.stock_count === "number" &&
    typeof v.price === "number"
  );
}

/** Last known copy of the inventory, kept in localStorage so the scanner and list work offline. */
export function readCache(): InventoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(isItem) : [];
  } catch {
    return [];
  }
}

export function writeCache(items: InventoryItem[]): boolean {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export function clearCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(LAST_SYNCED_KEY);
  } catch {
    /* ignore */
  }
}

/** Insert or replace one item in the cache (used after a local edit or scan). */
export function upsertCached(item: InventoryItem) {
  const cache = readCache();
  const idx = cache.findIndex((i) => i.id === item.id);
  if (idx >= 0) cache[idx] = item;
  else cache.push(item);
  writeCache(cache);
}

/** Overlay not-yet-synced offline edits on top of server data so the UI never shows stale numbers. */
export function applyQueue<T extends InventoryItem>(items: T[]): T[] {
  const queue = getQueue();
  if (queue.length === 0) return items;
  const byId = new Map(queue.map((c) => [c.itemId, c.payload]));
  return items.map((item) => {
    const payload = byId.get(item.id);
    return payload ? { ...item, ...payload } : item;
  });
}

export function findCachedByBarcode(code: string): InventoryItem | null {
  const hit = readCache().find((i) => i.qr_code === code);
  return hit ? applyQueue([hit])[0] : null;
}
