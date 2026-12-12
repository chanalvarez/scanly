"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { RequireAdmin } from "@/components/layout/RequireAdmin";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { useProducts } from "@/lib/use-products";
import { fetchTopMovers } from "@/lib/db";
import { formatPeso } from "@/lib/utils";
import { isLowStock } from "@/types/inventory";

export default function ReportsPage() {
  return (
    <RequireAdmin>
      <Reports />
    </RequireAdmin>
  );
}

function Reports() {
  const { products, loading, fromCache } = useProducts();
  const [movers, setMovers] = useState<{ product_id: string; product_name: string; units_out: number }[] | null>(null);
  const [moversError, setMoversError] = useState<string | null>(null);

  useEffect(() => {
    if (!navigator.onLine) {
      setMoversError("Top movers need an internet connection.");
      return;
    }
    void fetchTopMovers(30).then((r) => (r.ok ? setMovers(r.data) : setMoversError(r.error)));
  }, []);

  const stats = useMemo(() => {
    const active = products.filter((p) => p.is_active);
    const retail = active.reduce((s, p) => s + p.quantity_on_hand * p.unit_price, 0);
    const withCost = active.filter((p) => p.cost_price != null);
    const cost = withCost.reduce((s, p) => s + p.quantity_on_hand * (p.cost_price ?? 0), 0);
    const retailOfCosted = withCost.reduce((s, p) => s + p.quantity_on_hand * p.unit_price, 0);
    const margin = retailOfCosted > 0 ? ((retailOfCosted - cost) / retailOfCosted) * 100 : null;
    return { retail, cost, margin, missingCost: active.length - withCost.length, low: active.filter(isLowStock).sort((a, b) => a.quantity_on_hand - b.quantity_on_hand) };
  }, [products]);

  if (loading) return <Loader2 className="mx-auto mt-24 h-6 w-6 animate-spin text-primary" aria-label="Loading" />;

  return (
    <div className="flex flex-col gap-5 px-4 pb-6 pt-6">
      <PageHeader title="Reports" subtitle={fromCache ? "From your offline copy" : "Inventory at a glance"} backHref="/more" />

      <div className="grid grid-cols-2 gap-3">
        <Tile label="Inventory at retail" value={formatPeso(stats.retail)} />
        <Tile label="Inventory at cost" value={formatPeso(stats.cost)} />
        <Tile label="Margin" value={stats.margin === null ? "—" : `${stats.margin.toFixed(1)}%`} hint={stats.missingCost > 0 ? `${stats.missingCost} item${stats.missingCost > 1 ? "s" : ""} without a cost price are not counted` : "(retail − cost) ÷ retail"} />
        <Tile label="Low stock items" value={String(stats.low.length)} />
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Low stock</h2>
        {stats.low.length === 0 ? (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">Nothing is at or below its reorder level.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {stats.low.map((p) => (
              <li key={p.product_id}>
                <Link href={`/items/${p.product_id}`} className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-accent/50">
                  <span className="min-w-0 truncate text-sm font-medium">{p.product_name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    reorder at {p.reorder_level}
                    <Badge variant={p.quantity_on_hand === 0 ? "destructive" : "warning"}>{p.quantity_on_hand} left</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Top movers (last 30 days)</h2>
        {moversError ? (
          <p className="text-sm text-red-400">{moversError}</p>
        ) : !movers ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-primary" />
        ) : movers.length === 0 ? (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">No stock-outs recorded in the last 30 days.</p>
        ) : (
          <ol className="divide-y divide-border rounded-lg border border-border bg-card">
            {movers.map((m, i) => (
              <li key={m.product_id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-5 text-sm text-muted-foreground">{i + 1}</span>
                <Link href={`/items/${m.product_id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">{m.product_name}</Link>
                <span className="text-sm font-semibold tabular-nums">{m.units_out} out</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}
