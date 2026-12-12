"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CloudUpload, Loader2, Package, Plus, Sparkles, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { SearchBar } from "@/components/dashboard/SearchBar";
import { InventoryRow } from "@/components/dashboard/InventoryRow";
import { AddProductModal } from "@/components/products/AddProductModal";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useSession } from "@/lib/auth";
import { useProducts } from "@/lib/use-products";
import { getQueue } from "@/lib/offline-queue";
import { loadSampleItems } from "@/lib/sample-data";
import { cn, formatPeso } from "@/lib/utils";
import { isLowStock } from "@/types/inventory";

export function InventoryList() {
  const router = useRouter();
  const params = useSearchParams();
  const { isAdmin, store } = useSession();
  const { products, categories, loading, error, fromCache, lastSynced, refresh, upsertLocal } = useProducts();

  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<string>("all");
  const [lowOnly, setLowOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [prefill, setPrefill] = useState<string | undefined>();
  const [pending, setPending] = useState(0);
  const [loadingSamples, setLoadingSamples] = useState(false);

  // The scanner sends admins here with ?add=<barcode> when a code isn't in the inventory
  const addParam = params.get("add");
  useEffect(() => {
    if (addParam && isAdmin) {
      setPrefill(addParam.slice(0, 64));
      setAddOpen(true);
      router.replace("/");
    }
  }, [addParam, isAdmin, router]);

  useEffect(() => {
    const update = async () => setPending((await getQueue()).length);
    void update();
    window.addEventListener("scanly-queue-change", update);
    return () => window.removeEventListener("scanly-queue-change", update);
  }, []);

  const categoryName = useMemo(() => new Map(categories.map((c) => [c.category_id, c.category_name])), [categories]);
  const visible = useMemo(() => products.filter((p) => showInactive || p.is_active), [products, showInactive]);

  const stats = useMemo(() => {
    const active = products.filter((p) => p.is_active);
    return {
      count: active.length,
      units: active.reduce((s, p) => s + p.quantity_on_hand, 0),
      value: active.reduce((s, p) => s + p.quantity_on_hand * p.unit_price, 0),
      low: active.filter(isLowStock).length,
    };
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visible.filter((p) => {
      if (categoryId === "none" ? p.category_id !== null : categoryId !== "all" && p.category_id !== categoryId) return false;
      if (lowOnly && !isLowStock(p)) return false;
      if (!q) return true;
      return p.product_name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
    });
  }, [visible, query, categoryId, lowOnly]);

  const loadSamples = async () => {
    setLoadingSamples(true);
    const r = await loadSampleItems();
    setLoadingSamples(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(r.added > 0 ? `Added ${r.added} sample items` : "Sample items are already loaded");
    void refresh();
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading inventory" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold tracking-tight">{store?.name ?? "Inventory"}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Inventory</p>
        </div>
        {isAdmin && (
          <Button onClick={() => { setPrefill(undefined); setAddOpen(true); }} className="shrink-0 gap-1.5">
            <Plus className="h-4 w-4" /> Add product
          </Button>
        )}
      </div>

      {(fromCache || pending > 0) && (
        <div className="flex flex-col gap-2">
          {fromCache && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>Offline copy{lastSynced ? ` from ${new Date(lastSynced).toLocaleString()}` : ""}. Stock changes will sync later.</span>
            </div>
          )}
          {pending > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
              <CloudUpload className="h-4 w-4 shrink-0" />
              <span>{pending} change{pending > 1 ? "s" : ""} waiting to sync</span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p>{error}</p>
            <button className="mt-1 underline" onClick={() => void refresh()}>Try again</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Stat label="Products" value={String(stats.count)} />
        <Stat label="Total units" value={stats.units.toLocaleString("en-US")} />
        <Stat label="Retail value" value={formatPeso(stats.value, 0)} />
        <Stat label="Low stock" value={String(stats.low)} tone={stats.low > 0 ? "warn" : undefined} />
      </div>

      <SearchBar value={query} onChange={setQuery} />

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filters">
        <Chip active={categoryId === "all" && !lowOnly} onClick={() => { setCategoryId("all"); setLowOnly(false); }}>All</Chip>
        <Chip active={lowOnly} onClick={() => setLowOnly((v) => !v)} tone="warn">Low stock ({stats.low})</Chip>
        {categories.map((c) => (
          <Chip key={c.category_id} active={categoryId === c.category_id} onClick={() => setCategoryId(categoryId === c.category_id ? "all" : c.category_id)}>
            {c.category_name}
          </Chip>
        ))}
        {products.some((p) => p.category_id === null) && categories.length > 0 && (
          <Chip active={categoryId === "none"} onClick={() => setCategoryId(categoryId === "none" ? "all" : "none")}>No category</Chip>
        )}
      </div>

      {isAdmin && (
        <label className="flex items-center justify-between rounded-lg bg-secondary px-3 py-2 text-sm">
          <span className="text-muted-foreground">Show inactive products</span>
          <Switch checked={showInactive} onCheckedChange={setShowInactive} aria-label="Show inactive products" />
        </label>
      )}

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <Package className="h-10 w-10 text-muted-foreground/40" />
          {products.length === 0 ? (
            <>
              <p className="font-medium">No products yet</p>
              <p className="text-sm text-muted-foreground">
                {isAdmin ? "Add your first product, or load a few sample items to try Scanly." : "An admin needs to add products first."}
              </p>
              {isAdmin && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => { setPrefill(undefined); setAddOpen(true); }}>
                    <Plus className="mr-1.5 h-4 w-4" /> Add product
                  </Button>
                  <Button variant="outline" onClick={loadSamples} disabled={loadingSamples}>
                    {loadingSamples ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
                    Load sample items
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing matches your search or filters.</p>
          )}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((p) => (
            <li key={p.product_id}>
              <InventoryRow product={p} categoryName={p.category_id ? categoryName.get(p.category_id) : undefined} onClick={(x) => router.push(`/items/${x.product_id}`)} />
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <AddProductModal
          open={addOpen}
          onOpenChange={setAddOpen}
          categories={categories}
          existing={products}
          prefillBarcode={prefill}
          onAdded={(p) => {
            upsertLocal(p);
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-xl font-bold tabular-nums", tone === "warn" && "text-amber-400")}>{value}</p>
    </div>
  );
}

function Chip({ active, onClick, children, tone }: { active: boolean; onClick: () => void; children: React.ReactNode; tone?: "warn" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active ? (tone === "warn" ? "border-amber-500 bg-amber-500/20 text-amber-300" : "border-primary bg-primary/20 text-primary") : "border-border text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}
