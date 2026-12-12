import { ArrowDownRight, ArrowUpRight, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MovementRow } from "@/lib/db";

const LABEL = { stock_in: "Stock in", stock_out: "Stock out", adjustment: "Adjustment" } as const;

/** Read-only list of movements; used on the item page and the movements log. */
export function MovementList({ rows, showProduct = false }: { rows: MovementRow[]; showProduct?: boolean }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">No movements yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
      {rows.map((m) => {
        const Icon = m.movement_type === "stock_in" ? ArrowUpRight : m.movement_type === "stock_out" ? ArrowDownRight : SlidersHorizontal;
        return (
          <li key={m.movement_id} className="flex items-start gap-3 px-3 py-2.5">
            <Icon
              className={cn("mt-0.5 h-4 w-4 shrink-0", m.movement_type === "stock_in" ? "text-emerald-400" : m.movement_type === "stock_out" ? "text-red-400" : "text-amber-400")}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <span className="font-medium">{LABEL[m.movement_type]}</span>{" "}
                <span className={cn("font-semibold tabular-nums", m.quantity_change > 0 ? "text-emerald-400" : "text-red-400")}>
                  {m.quantity_change > 0 ? "+" : ""}
                  {m.quantity_change}
                </span>{" "}
                <span className="text-muted-foreground">→ {m.quantity_after}</span>
              </p>
              {showProduct && m.products && <p className="truncate text-xs text-foreground/80">{m.products.product_name}</p>}
              {m.remarks && <p className="break-words text-xs text-muted-foreground">{m.remarks}</p>}
              <p className="text-xs text-muted-foreground">
                {new Date(m.created_at).toLocaleString()} · {m.users?.full_name ?? "Former member"}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
