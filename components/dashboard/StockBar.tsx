import { cn } from "@/lib/utils";

interface StockBarProps {
  count: number;
  reorderLevel: number;
}

/** Red at or below the reorder level (the paper's low-stock rule), amber up to double that, then green. */
export function stockTone(count: number, reorderLevel: number): "low" | "warn" | "ok" {
  if (count <= reorderLevel) return "low";
  if (count <= reorderLevel * 2) return "warn";
  return "ok";
}

export function StockBar({ count, reorderLevel }: StockBarProps) {
  const max = Math.max(20, reorderLevel * 3);
  const pct = Math.min((count / max) * 100, 100);
  const tone = stockTone(count, reorderLevel);
  const color = tone === "low" ? "bg-red-500" : tone === "warn" ? "bg-amber-500" : "bg-emerald-500";
  const textColor = tone === "low" ? "text-red-400" : tone === "warn" ? "text-amber-400" : "text-emerald-400";

  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn("min-w-[2rem] text-right text-sm font-semibold tabular-nums", textColor)}>{count}</span>
    </div>
  );
}
