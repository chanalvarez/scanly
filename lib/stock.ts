import { addToQueue } from "@/lib/offline-queue";
import { recordMovement } from "@/lib/db";
import { upsertCached } from "@/lib/offline-cache";
import { isSupabaseConfigured } from "@/lib/supabase";
import type { MovementType, Product } from "@/types/inventory";

export type MovementOutcome =
  | { status: "applied"; quantityAfter: number }
  | { status: "queued"; quantityAfter: number }
  | { status: "error"; message: string };

export interface MovementContext {
  storeId: string;
  userId: string;
  /** Force offline queueing (the "Offline mode" switch in Settings). */
  offlineMode: boolean;
}

export function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // Fallback for very old browsers (non-secure contexts): RFC 4122 v4 from getRandomValues/Math.random
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Apply a stock in/out/adjustment.
 * - Online: calls record_stock_movement (the only way stock can change).
 * - Offline (or the connection drops mid-request): the change is queued as a delta with a
 *   client_request_id. If the first attempt actually reached the server, the retry is a no-op.
 * `quantity` is positive for stock_in/stock_out and a signed change for adjustments.
 */
export async function submitMovement(
  product: Product,
  type: MovementType,
  quantity: number,
  remarks: string | null,
  ctx: MovementContext
): Promise<MovementOutcome> {
  const requestId = newRequestId();
  const delta = type === "stock_out" ? -quantity : quantity;
  const expected = product.quantity_on_hand + delta;

  const queue = async (): Promise<MovementOutcome> => {
    const saved = await addToQueue({
      client_request_id: requestId,
      store_id: ctx.storeId,
      user_id: ctx.userId,
      product_id: product.product_id,
      product_name: product.product_name,
      movement_type: type,
      quantity,
      remarks,
      created_at: new Date().toISOString(),
    });
    if (!saved) return { status: "error", message: "Couldn't save this change offline (browser storage is full or blocked)." };
    return { status: "queued", quantityAfter: expected };
  };

  if (ctx.offlineMode || !isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) return queue();

  const res = await recordMovement(product.product_id, type, quantity, remarks, requestId);
  if (res.ok) {
    await upsertCached({ ...product, quantity_on_hand: res.data.quantity_after });
    return { status: "applied", quantityAfter: res.data.quantity_after };
  }
  if (res.network) return queue(); // same request id: safe even if the server did receive it
  return { status: "error", message: res.error };
}
