import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Category, Product } from "@/types/inventory";

export interface PendingMovement {
  /** Doubles as the idempotency key sent to record_stock_movement. */
  client_request_id: string;
  store_id: string;
  user_id: string;
  product_id: string;
  product_name: string;
  movement_type: "stock_in" | "stock_out" | "adjustment";
  /** Positive for stock_in/stock_out, signed for adjustment (same as the RPC argument). */
  quantity: number;
  remarks: string | null;
  created_at: string;
}

interface ScanlyDB extends DBSchema {
  products: { key: string; value: Product };
  categories: { key: string; value: Category };
  queue: { key: string; value: PendingMovement; indexes: { by_created: string } };
  meta: { key: string; value: unknown };
}

const DB_NAME = "scanly";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ScanlyDB> | null> | null = null;

/** In-memory fallback when IndexedDB is blocked (some private modes): the app keeps working, just without persistence. */
const memory = {
  products: new Map<string, Product>(),
  categories: new Map<string, Category>(),
  queue: new Map<string, PendingMovement>(),
  meta: new Map<string, unknown>(),
};

export function getDb(): Promise<IDBPDatabase<ScanlyDB> | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = openDB<ScanlyDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore("products", { keyPath: "product_id" });
        db.createObjectStore("categories", { keyPath: "category_id" });
        const q = db.createObjectStore("queue", { keyPath: "client_request_id" });
        q.createIndex("by_created", "created_at");
        db.createObjectStore("meta");
      },
    }).catch(() => null);
  }
  return dbPromise;
}

type StoreName = "products" | "categories" | "queue";

export async function idbGetAll<S extends StoreName>(store: S): Promise<ScanlyDB[S]["value"][]> {
  const db = await getDb();
  if (!db) return Array.from((memory[store] as Map<string, unknown>).values()) as ScanlyDB[S]["value"][];
  return (await db.getAll(store)) as ScanlyDB[S]["value"][];
}

export async function idbGet<S extends StoreName>(store: S, key: string): Promise<ScanlyDB[S]["value"] | undefined> {
  const db = await getDb();
  if (!db) return (memory[store] as Map<string, unknown>).get(key) as ScanlyDB[S]["value"] | undefined;
  return (await db.get(store, key)) as ScanlyDB[S]["value"] | undefined;
}

export async function idbPut<S extends StoreName>(store: S, value: ScanlyDB[S]["value"]): Promise<boolean> {
  const db = await getDb();
  try {
    if (!db) {
      const key = (value as unknown as Record<string, string>)[store === "products" ? "product_id" : store === "categories" ? "category_id" : "client_request_id"];
      (memory[store] as Map<string, unknown>).set(key, value);
      return true;
    }
    await db.put(store, value as never);
    return true;
  } catch {
    return false;
  }
}

export async function idbDelete(store: StoreName, key: string): Promise<void> {
  const db = await getDb();
  if (!db) memory[store].delete(key);
  else await db.delete(store, key);
}

/** Replace the whole content of a store in one transaction. */
export async function idbReplaceAll<S extends "products" | "categories">(store: S, values: ScanlyDB[S]["value"][]): Promise<boolean> {
  const db = await getDb();
  try {
    if (!db) {
      memory[store].clear();
      const key = store === "products" ? "product_id" : "category_id";
      values.forEach((v) => (memory[store] as Map<string, unknown>).set((v as unknown as Record<string, string>)[key], v));
      return true;
    }
    const tx = db.transaction(store, "readwrite");
    await tx.store.clear();
    await Promise.all(values.map((v) => tx.store.put(v as never)));
    await tx.done;
    return true;
  } catch {
    return false;
  }
}

export async function idbGetMeta<T>(key: string): Promise<T | undefined> {
  const db = await getDb();
  if (!db) return memory.meta.get(key) as T | undefined;
  return (await db.get("meta", key)) as T | undefined;
}

export async function idbSetMeta(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  if (!db) memory.meta.set(key, value);
  else await db.put("meta", value, key);
}

export async function idbDeleteMeta(key: string): Promise<void> {
  const db = await getDb();
  if (!db) memory.meta.delete(key);
  else await db.delete("meta", key);
}

/** Wipe every cached table (products, categories, profile, queue). Called on sign-out or store change. */
export async function idbClearAll(): Promise<void> {
  Object.values(memory).forEach((m) => m.clear());
  const db = await getDb();
  if (!db) return;
  try {
    const tx = db.transaction(["products", "categories", "queue", "meta"], "readwrite");
    await Promise.all([tx.objectStore("products").clear(), tx.objectStore("categories").clear(), tx.objectStore("queue").clear(), tx.objectStore("meta").clear()]);
    await tx.done;
  } catch {
    /* ignore */
  }
}
