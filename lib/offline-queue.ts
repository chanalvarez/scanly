import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { isNetworkError } from "@/lib/validation";

export interface PendingChange {
  itemId: string;
  itemName: string;
  payload: {
    stock_count?: number;
    name?: string;
    sku?: string;
    qr_code?: string;
    price?: number;
  };
  timestamp: string;
}

export interface FlushResult {
  /** Changes uploaded successfully. */
  synced: number;
  /** Changes kept in the queue to retry later (e.g. no internet). */
  failed: number;
  /** Changes the server rejected for good (item deleted, duplicate SKU, blocked by RLS…) and were dropped. */
  discarded: number;
}

const QUEUE_KEY = "scanly-offline-queue";

function isPendingChange(value: unknown): value is PendingChange {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.itemId === "string" &&
    typeof v.itemName === "string" &&
    typeof v.timestamp === "string" &&
    typeof v.payload === "object" &&
    v.payload !== null
  );
}

export function getQueue(): PendingChange[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(isPendingChange) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: PendingChange[]): boolean {
  try {
    if (queue.length === 0) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    window.dispatchEvent(new Event("scanly-queue-change"));
    return true;
  } catch {
    // Storage full or blocked (private mode). The caller decides how to tell the user.
    return false;
  }
}

/** Queue a change for later upload. Returns false if the browser refused to store it. */
export function addToQueue(change: PendingChange): boolean {
  if (typeof window === "undefined") return false;
  const queue = getQueue();
  // If the same item already has a queued change, merge the payloads (latest wins)
  const existing = queue.findIndex((c) => c.itemId === change.itemId);
  if (existing >= 0) {
    queue[existing] = {
      ...queue[existing],
      itemName: change.itemName,
      payload: { ...queue[existing].payload, ...change.payload },
      timestamp: change.timestamp,
    };
  } else {
    queue.push(change);
  }
  return writeQueue(queue);
}

export function clearQueue() {
  if (typeof window === "undefined") return;
  writeQueue([]);
}

let flushing: Promise<FlushResult> | null = null;

/**
 * Upload all queued changes. Safe to call from several places at once: concurrent calls share
 * the same run, and changes queued *while* a flush is running are never lost.
 */
export function flushQueue(): Promise<FlushResult> {
  if (!flushing) {
    flushing = doFlush().finally(() => {
      flushing = null;
    });
  }
  return flushing;
}

async function doFlush(): Promise<FlushResult> {
  const queue = getQueue();
  if (queue.length === 0) return { synced: 0, failed: 0, discarded: 0 };

  // Nothing to try: no backend configured or the device is offline.
  if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return { synced: 0, failed: queue.length, discarded: 0 };
  }

  let synced = 0;
  let failed = 0;
  let discarded = 0;
  // itemId -> timestamp of the entry we finished with (synced or discarded)
  const done = new Map<string, string>();

  for (const change of queue) {
    const { data, error } = await supabase
      .from("inventory")
      .update({ ...change.payload, updated_at: new Date().toISOString() })
      .eq("id", change.itemId)
      .select("id");

    if (error) {
      if (isNetworkError(error)) {
        failed++; // keep for the next attempt
      } else {
        discarded++; // the server said no — retrying would fail forever
        done.set(change.itemId, change.timestamp);
      }
    } else if (!data || data.length === 0) {
      discarded++; // row no longer exists (or RLS hid it)
      done.set(change.itemId, change.timestamp);
    } else {
      synced++;
      done.set(change.itemId, change.timestamp);
    }
  }

  // Re-read the queue: keep everything we did not finish, plus anything edited during the flush.
  const remaining = getQueue().filter((c) => done.get(c.itemId) !== c.timestamp);
  writeQueue(remaining);

  if (synced > 0) {
    window.dispatchEvent(new Event("scanly-sync-complete"));
  }

  return { synced, failed, discarded };
}
