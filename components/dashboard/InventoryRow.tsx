"use client";

import { Badge } from "@/components/ui/badge";
import { StockBar } from "@/components/dashboard/StockBar";
import { useSettings } from "@/lib/use-settings";
import { formatPeso } from "@/lib/utils";
import type { InventoryItem } from "@/types/inventory";

interface InventoryRowProps {
  item: InventoryItem;
  onClick: (item: InventoryItem) => void;
}

export function InventoryRow({ item, onClick }: InventoryRowProps) {
  const { settings } = useSettings();
  const isLowStock = item.stock_count < settings.lowStockThreshold;

  return (
    <button
      onClick={() => onClick(item)}
      className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors active:bg-accent hover:bg-accent/50"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-medium text-foreground">{item.name}</p>
          {isLowStock && (
            <Badge variant="destructive" className="shrink-0 text-[10px]">
              Low Stock
            </Badge>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          SKU: {item.sku} &middot; {formatPeso(item.price)}
        </p>
      </div>
      <div className="shrink-0">
        <StockBar count={item.stock_count} threshold={settings.lowStockThreshold} />
      </div>
    </button>
  );
}
