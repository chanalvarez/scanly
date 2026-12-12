import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyDbError, isNetworkError } from "@/lib/validation";
import { idbDelete, idbGetAll, idbPut, type PendingMovement } from "@/lib/idb";

export type { PendingMovement };

export interface FlushResult {
  /** Changes uploaded successfully. */
  synced: number;
  /** Changes kept in the queue to retry later (e.g. no internet). */
  failed: number;
  /** Changes the server rejected for good (not enough stock, item deactivated, no permission…). */
  discarded: number;
  /** One readable line per discarded change, e.g. "Cola: Not enough stock: only 2 in stock." */
  reasons: string[];
}

const changed = () => typeof window !== "undefined" && window.dispatchEvent(new Event("scanly-queue-change"));

/** Pending stock changes, oldest first. */
export async function getQueue(): Promise<PendingMovement[]> {
  if (typeof window === "undefined") return [];
  const all = await idbGetAll("queue");
  return all.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Net stock delta of pending changes per product, used to show the right number while offline. */
export async function pendingDeltas(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const m of await getQueue()) {
    const delta = m.movement_type === "stock_out" ? -m.quantity : m.quantity;
    map.set(m.product_id, (map.get(m.product_id) ?? 0) + delta);
  }
  return map;
}

/** Queue a stock change for later upload. Returns false if the browser refused to store it. */
export async function addToQueue(change: PendingMovement): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const ok = await idbPut("queue", change);
  if (ok) changed();
  return ok;
}

export async function clearQueue() {
  const all = await getQueue();
  await Promise.all(all.map((m) => idbDelete("queue", m.client_request_id)));
  changed();
}

let flushing: Promise<FlushResult> | null = null;

/**
 * Upload all queued changes through record_stock_movement. Safe to call from several places at
 * once: concurrent calls share one run. Every change carries its client_request_id, so a retry
 * after a dropped connection can never apply twice.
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
  const queue = await getQueue();
  const result: FlushResult = { synced: 0, failed: 0, discarded: 0, reasons: [] };
  if (queue.length === 0) return result;

  if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
    result.failed = queue.length;
    return result;
  }

  for (let i = 0; i < queue.length; i++) {
    const change = queue[i];
    const { error } = await supabase.rpc("record_stock_movement", {
      p_product_id: change.product_id,
      p_type: change.movement_type,
      p_quantity: change.quantity,
      p_remarks: change.remarks,
      p_client_request_id: change.client_request_id,
    });

    if (!error) {
      result.synced++;
      await idbDelete("queue", change.client_request_id);
    } else if (isNetworkError(error)) {
      // Connection dropped mid-way: keep this and everything after it, in order.
      result.failed += queue.length - i;
      break;
    } else {
      // The server said no: retrying would fail forever. Drop it and say why.
      result.discarded++;
      result.reasons.push(`${change.product_name}: ${friendlyDbError(error)}`);
      await idbDelete("queue", change.client_request_id);
    }
  }

  changed();
  if (result.synced > 0 || result.discarded > 0) window.dispatchEvent(new Event("scanly-sync-complete"));
  return result;
}
