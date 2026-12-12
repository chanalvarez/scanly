import { supabase } from "@/lib/supabase";
import { friendlyDbError, isNetworkError, type ProductFields } from "@/lib/validation";
import type { Category, Member, MovementType, Product, StockMovement } from "@/types/inventory";

/**
 * Every products query lists its columns explicitly. cost_price is not selectable by the API
 * roles at all (see supabase/schema.sql), so `select *` on products would fail by design.
 */
export const PRODUCT_COLUMNS =
  "product_id, store_id, category_id, barcode, sku, product_name, unit_price, quantity_on_hand, reorder_level, is_active, created_at, updated_at";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; network: boolean };

const fail = (error: Parameters<typeof friendlyDbError>[0]): { ok: false; error: string; network: boolean } => ({
  ok: false,
  error: friendlyDbError(error),
  network: isNetworkError(error),
});

/** supabase-js throws (instead of returning an error) in a few offline edge cases. */
async function guard<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await fn();
  } catch {
    return { ok: false, error: "Can't reach the server. Check your internet connection.", network: true };
  }
}

const PAGE = 1000;

export function fetchProducts(isAdmin: boolean): Promise<Result<Product[]>> {
  return guard(async () => {
    const rows: Product[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .order("product_name")
        .order("product_id")
        .range(from, from + PAGE - 1);
      if (error) return fail(error);
      rows.push(...((data ?? []) as unknown as Product[]));
      if (!data || data.length < PAGE) break;
    }
    if (isAdmin) {
      const costs = await fetchCosts();
      if (costs.ok) rows.forEach((p) => (p.cost_price = costs.data.get(p.product_id) ?? null));
    }
    return { ok: true, data: rows };
  });
}

/** Admin-only: cost prices come from an RPC because the column isn't readable directly. */
export function fetchCosts(): Promise<Result<Map<string, number | null>>> {
  return guard(async () => {
    const { data, error } = await supabase.rpc("get_product_costs");
    if (error) return fail(error);
    const map = new Map<string, number | null>();
    (data as { product_id: string; cost_price: number | null }[] | null)?.forEach((r) => map.set(r.product_id, r.cost_price));
    return { ok: true, data: map };
  });
}

export function fetchCategories(): Promise<Result<Category[]>> {
  return guard(async () => {
    const { data, error } = await supabase.from("categories").select("category_id, store_id, category_name").order("category_name");
    if (error) return fail(error);
    return { ok: true, data: (data ?? []) as Category[] };
  });
}

/** `data` is null when the item doesn't exist in the caller's store (RLS hides other stores). */
export function fetchProduct(id: string, isAdmin: boolean): Promise<Result<Product | null>> {
  return guard(async () => {
    const { data, error } = await supabase.from("products").select(PRODUCT_COLUMNS).eq("product_id", id).maybeSingle();
    if (error) return fail(error);
    if (!data) return { ok: true, data: null };
    const product = data as unknown as Product;
    if (isAdmin) {
      const costs = await fetchCosts();
      if (costs.ok) product.cost_price = costs.data.get(product.product_id) ?? null;
    }
    return { ok: true, data: product };
  });
}

export function fetchProductByBarcode(barcode: string): Promise<Result<Product | null>> {
  return guard(async () => {
    const { data, error } = await supabase.from("products").select(PRODUCT_COLUMNS).eq("barcode", barcode).maybeSingle();
    if (error) return fail(error);
    return { ok: true, data: (data as unknown as Product) ?? null };
  });
}

export function createProduct(storeId: string, f: ProductFields): Promise<Result<Product>> {
  return guard(async () => {
    const { data, error } = await supabase
      .from("products")
      .insert({
        store_id: storeId,
        category_id: f.category_id,
        barcode: f.barcode,
        sku: f.sku,
        product_name: f.product_name,
        unit_price: f.unit_price,
        cost_price: f.cost_price,
        reorder_level: f.reorder_level,
      })
      .select(PRODUCT_COLUMNS)
      .single();
    if (error) return fail(error);
    let product = data as unknown as Product;
    product.cost_price = f.cost_price;
    if (f.opening_stock > 0) {
      const moved = await recordMovement(product.product_id, "stock_in", f.opening_stock, "Opening stock", crypto.randomUUID());
      if (moved.ok) product = { ...product, quantity_on_hand: moved.data.quantity_after };
      else return { ok: false, error: `The product was added, but the opening stock wasn't recorded: ${moved.error}`, network: moved.network };
    }
    return { ok: true, data: product };
  });
}

export function updateProduct(id: string, f: Omit<ProductFields, "opening_stock">): Promise<Result<Product>> {
  return guard(async () => {
    const { data, error } = await supabase
      .from("products")
      .update({
        category_id: f.category_id,
        barcode: f.barcode,
        sku: f.sku,
        product_name: f.product_name,
        unit_price: f.unit_price,
        cost_price: f.cost_price,
        reorder_level: f.reorder_level,
      })
      .eq("product_id", id)
      .select(PRODUCT_COLUMNS);
    if (error) return fail(error);
    if (!data || data.length === 0) return { ok: false, error: "You don't have permission to edit this item, or it no longer exists.", network: false };
    const product = data[0] as unknown as Product;
    product.cost_price = f.cost_price;
    return { ok: true, data: product };
  });
}

export function setProductActive(id: string, active: boolean): Promise<Result<Product>> {
  return guard(async () => {
    const { data, error } = await supabase.from("products").update({ is_active: active }).eq("product_id", id).select(PRODUCT_COLUMNS);
    if (error) return fail(error);
    if (!data || data.length === 0) return { ok: false, error: "You don't have permission to change this item.", network: false };
    return { ok: true, data: data[0] as unknown as Product };
  });
}

export function recordMovement(
  productId: string,
  type: MovementType,
  quantity: number,
  remarks: string | null,
  requestId: string
): Promise<Result<StockMovement>> {
  return guard(async () => {
    const { data, error } = await supabase.rpc("record_stock_movement", {
      p_product_id: productId,
      p_type: type,
      p_quantity: quantity,
      p_remarks: remarks,
      p_client_request_id: requestId,
    });
    if (error) return fail(error);
    return { ok: true, data: data as StockMovement };
  });
}

// --- categories ------------------------------------------------------------
export function createCategory(storeId: string, name: string): Promise<Result<Category>> {
  return guard(async () => {
    const { data, error } = await supabase.from("categories").insert({ store_id: storeId, category_name: name }).select("category_id, store_id, category_name").single();
    if (error) return fail(error);
    return { ok: true, data: data as Category };
  });
}

export function renameCategory(id: string, name: string): Promise<Result<null>> {
  return guard(async () => {
    const { data, error } = await supabase.from("categories").update({ category_name: name }).eq("category_id", id).select("category_id");
    if (error) return fail(error);
    if (!data?.length) return { ok: false, error: "Category not found or you don't have permission.", network: false };
    return { ok: true, data: null };
  });
}

export function deleteCategory(id: string): Promise<Result<null>> {
  return guard(async () => {
    const { data, error } = await supabase.from("categories").delete().eq("category_id", id).select("category_id");
    if (error) return fail(error);
    if (!data?.length) return { ok: false, error: "Category not found or you don't have permission.", network: false };
    return { ok: true, data: null };
  });
}

// --- movements ---------------------------------------------------------------
export interface MovementRow extends StockMovement {
  products: { product_name: string; sku: string | null } | null;
  users: { full_name: string } | null;
}

const MOVEMENT_SELECT =
  "movement_id, store_id, product_id, user_id, movement_type, quantity_change, quantity_after, remarks, client_request_id, created_at, products(product_name, sku), users(full_name)";

export interface MovementFilters {
  from?: string; // yyyy-mm-dd (local)
  to?: string;
  productId?: string;
  type?: MovementType | "";
  userId?: string;
}

function startOfLocalDay(d: string) {
  return new Date(`${d}T00:00:00`).toISOString();
}
function startOfNextLocalDay(d: string) {
  const date = new Date(`${d}T00:00:00`);
  date.setDate(date.getDate() + 1);
  return date.toISOString();
}

export function fetchMovements(filters: MovementFilters, page: number, pageSize: number): Promise<Result<{ rows: MovementRow[]; total: number }>> {
  return guard(async () => {
    let q = supabase.from("stock_movements").select(MOVEMENT_SELECT, { count: "exact" });
    if (filters.from) q = q.gte("created_at", startOfLocalDay(filters.from));
    if (filters.to) q = q.lt("created_at", startOfNextLocalDay(filters.to));
    if (filters.productId) q = q.eq("product_id", filters.productId);
    if (filters.type) q = q.eq("movement_type", filters.type);
    if (filters.userId) q = q.eq("user_id", filters.userId);
    const { data, error, count } = await q
      .order("created_at", { ascending: false })
      .order("movement_id", { ascending: false })
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) return fail(error);
    return { ok: true, data: { rows: (data ?? []) as unknown as MovementRow[], total: count ?? 0 } };
  });
}

export function fetchProductHistory(productId: string, limit = 50): Promise<Result<MovementRow[]>> {
  return guard(async () => {
    const { data, error } = await supabase
      .from("stock_movements")
      .select(MOVEMENT_SELECT)
      .eq("product_id", productId)
      .order("created_at", { ascending: false })
      .order("movement_id", { ascending: false })
      .limit(limit);
    if (error) return fail(error);
    return { ok: true, data: (data ?? []) as unknown as MovementRow[] };
  });
}

// --- team & store ------------------------------------------------------------
export function fetchMembers(): Promise<Result<Member[]>> {
  return guard(async () => {
    const { data, error } = await supabase.from("users").select("user_id, full_name, email, role, is_active, created_at").order("full_name");
    if (error) return fail(error);
    return { ok: true, data: (data ?? []) as Member[] };
  });
}

export function rpcVoid(fn: "set_member_role" | "set_member_active", args: Record<string, unknown>): Promise<Result<null>> {
  return guard(async () => {
    const { error } = await supabase.rpc(fn, args);
    if (error) return fail(error);
    return { ok: true, data: null };
  });
}

export function rpcText(fn: "get_store_code" | "regenerate_store_code"): Promise<Result<string>> {
  return guard(async () => {
    const { data, error } = await supabase.rpc(fn);
    if (error) return fail(error);
    return { ok: true, data: String(data) };
  });
}

export function updateStoreDetails(storeId: string, v: { store_name: string; address: string | null; contact_number: string | null }): Promise<Result<null>> {
  return guard(async () => {
    const { data, error } = await supabase.from("stores").update(v).eq("store_id", storeId).select("store_id");
    if (error) return fail(error);
    if (!data?.length) return { ok: false, error: "Only admins can change store details.", network: false };
    return { ok: true, data: null };
  });
}

export function updateMyName(userId: string, fullName: string): Promise<Result<null>> {
  return guard(async () => {
    const { data, error } = await supabase.from("users").update({ full_name: fullName }).eq("user_id", userId).select("user_id");
    if (error) return fail(error);
    if (!data?.length) return { ok: false, error: "Couldn't update your name.", network: false };
    return { ok: true, data: null };
  });
}

export function fetchTopMovers(days = 30): Promise<Result<{ product_id: string; product_name: string; units_out: number }[]>> {
  return guard(async () => {
    const { data, error } = await supabase.rpc("report_top_movers", { p_days: days });
    if (error) return fail(error);
    return { ok: true, data: (data ?? []) as { product_id: string; product_name: string; units_out: number }[] };
  });
}
