export type Role = "admin" | "staff";
export type MovementType = "stock_in" | "stock_out" | "adjustment";

export interface Product {
  product_id: string;
  store_id: string;
  category_id: string | null;
  barcode: string;
  sku: string | null;
  product_name: string;
  unit_price: number;
  /** Only present for admins (fetched through get_product_costs()). Never selected directly. */
  cost_price?: number | null;
  quantity_on_hand: number;
  reorder_level: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  category_id: string;
  store_id: string;
  category_name: string;
}

export interface Profile {
  user_id: string;
  store_id: string;
  full_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  store_name: string;
  store_address: string | null;
  store_contact: string | null;
}

export interface Member {
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface StockMovement {
  movement_id: number;
  store_id: string;
  product_id: string;
  user_id: string | null;
  movement_type: MovementType;
  quantity_change: number;
  quantity_after: number;
  remarks: string | null;
  client_request_id: string | null;
  created_at: string;
}

/** Low stock rule from the project paper: quantity_on_hand <= reorder_level. */
export function isLowStock(p: Pick<Product, "quantity_on_hand" | "reorder_level">): boolean {
  return p.quantity_on_hand <= p.reorder_level;
}
