"use client";

import { Badge } from "@/components/ui/badge";
import { StockBar } from "@/components/dashboard/StockBar";
import { formatPeso } from "@/lib/utils";
import { isLowStock, type Product } from "@/types/inventory";

interface InventoryRowProps {
  product: Product;
  categoryName?: string;
  onClick: (product: Product) => void;
}

export function InventoryRow({ product, categoryName, onClick }: InventoryRowProps) {
  return (
    <button
      onClick={() => onClick(product)}
      className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors active:bg-accent hover:bg-accent/50"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-medium text-foreground">{product.product_name}</p>
          {!product.is_active && (
            <Badge variant="outline" className="shrink-0 text-[10px]">
              Inactive
            </Badge>
          )}
          {product.is_active && isLowStock(product) && (
            <Badge variant="destructive" className="shrink-0 text-[10px]">
              Low Stock
            </Badge>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {product.sku ? `SKU: ${product.sku} · ` : ""}
          {formatPeso(product.unit_price)}
          {categoryName ? ` · ${categoryName}` : ""}
        </p>
      </div>
      <div className="shrink-0">
        <StockBar count={product.quantity_on_hand} reorderLevel={product.reorder_level} />
      </div>
    </button>
  );
}
