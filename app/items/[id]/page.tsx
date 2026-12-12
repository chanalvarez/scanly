"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Loader2, PackageX, Pencil, Power, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { LabelPreview } from "@/components/labels/LabelPreview";
import { BarcodeView } from "@/components/items/BarcodeView";
import { StockPanel } from "@/components/items/StockPanel";
import { MovementList } from "@/components/items/MovementList";
import { ProductForm } from "@/components/products/ProductForm";
import { stockTone } from "@/components/dashboard/StockBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSession } from "@/lib/auth";
import { useProducts } from "@/lib/use-products";
import { fetchProductHistory, setProductActive, type MovementRow } from "@/lib/db";
import { upsertCached } from "@/lib/offline-cache";
import { cn, formatPeso } from "@/lib/utils";
import { isLowStock } from "@/types/inventory";

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const { isAdmin } = useSession();
  const { products, categories, loading, fromCache, upsertLocal, refresh } = useProducts();
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<MovementRow[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [togglingActive, setTogglingActive] = useState(false);

  const product = products.find((p) => p.product_id === id) ?? null;
  const quantity = product?.quantity_on_hand;

  // History: latest 50 movements. Reloads when the quantity changes (our own or someone else's).
  useEffect(() => {
    if (!id || !navigator.onLine) return;
    let cancelled = false;
    fetchProductHistory(id).then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setHistory(r.data);
        setHistoryError(null);
      } else if (!r.network) setHistoryError(r.error);
    });
    return () => {
      cancelled = true;
    };
  }, [id, quantity]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading item" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 px-8 text-center">
        <PackageX className="h-12 w-12 text-muted-foreground/50" />
        <div>
          <h1 className="text-lg font-semibold">Item not found in your store</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {fromCache
              ? "It isn't in your offline copy. Connect to the internet and try again."
              : "It may belong to another store, have been removed, or the link is wrong."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/">Inventory</Link>
          </Button>
          <Button asChild>
            <Link href="/scan">Scan again</Link>
          </Button>
        </div>
      </div>
    );
  }

  const category = categories.find((c) => c.category_id === product.category_id)?.category_name;
  const tone = stockTone(product.quantity_on_hand, product.reorder_level);

  const toggleActive = async () => {
    if (!navigator.onLine) return toast.error("You're offline. Changing an item's status needs an internet connection.");
    setTogglingActive(true);
    const r = await setProductActive(product.product_id, !product.is_active);
    setTogglingActive(false);
    if (!r.ok) return toast.error(r.error);
    const updated = { ...r.data, cost_price: product.cost_price, quantity_on_hand: product.quantity_on_hand };
    upsertLocal(updated);
    void upsertCached(updated);
    toast.success(updated.is_active ? "Item reactivated" : "Item deactivated");
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-6">
      <PageHeader title={product.product_name} subtitle={category ?? "No category"} backHref="/" />

      {fromCache && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
          <WifiOff className="h-4 w-4 shrink-0" /> Offline copy. Stock changes will sync later.
        </div>
      )}

      <BarcodeView value={product.barcode} testId="item-barcode" />

      <Card>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">In stock</p>
              <p className={cn("text-4xl font-bold tabular-nums", tone === "low" ? "text-red-400" : tone === "warn" ? "text-amber-400" : "text-emerald-400")}>
                {product.quantity_on_hand}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {!product.is_active && <Badge variant="outline">Inactive</Badge>}
              {product.is_active && isLowStock(product) && <Badge variant="destructive">Low stock</Badge>}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Detail label="Price" value={formatPeso(product.unit_price)} />
            {isAdmin && <Detail label="Cost" value={product.cost_price != null ? formatPeso(product.cost_price) : "—"} />}
            <Detail label="Reorder level" value={String(product.reorder_level)} />
            <Detail label="SKU" value={product.sku ?? "—"} />
            <Detail label="Barcode" value={product.barcode} className="col-span-2 break-all font-mono" />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Stock</CardTitle>
        </CardHeader>
        <CardContent>
          <StockPanel product={product} onChanged={(p) => { upsertLocal(p); void refresh(); }} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Label</CardTitle>
        </CardHeader>
        <CardContent>
          <LabelPreview
            product={product}
            takenBarcodes={products.map((p) => p.barcode)}
            onBarcodeSaved={(p) => {
              upsertLocal({ ...product, barcode: p.barcode });
              void upsertCached({ ...product, barcode: p.barcode });
              void refresh();
            }}
          />
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Manage item</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {editing ? (
              <ProductForm
                product={product}
                categories={categories}
                existing={products}
                onCancel={() => setEditing(false)}
                onSaved={(p) => {
                  upsertLocal(p);
                  void upsertCached(p);
                  setEditing(false);
                }}
              />
            ) : (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="mr-1.5 h-4 w-4" /> Edit details
              </Button>
            )}
            <Button variant={product.is_active ? "outline" : "default"} onClick={toggleActive} disabled={togglingActive}>
              {togglingActive ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Power className="mr-1.5 h-4 w-4" />}
              {product.is_active ? "Deactivate item" : "Reactivate item"}
            </Button>
            {product.is_active && <p className="text-xs text-muted-foreground">Items are never deleted: deactivating hides them from staff and keeps the history.</p>}
          </CardContent>
        </Card>
      )}

      <section aria-labelledby="history-title" className="flex flex-col gap-2">
        <h2 id="history-title" className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">
          History (latest 50)
        </h2>
        {historyError ? (
          <p className="text-sm text-red-400">{historyError}</p>
        ) : history ? (
          <MovementList rows={history} />
        ) : (
          <p className="py-4 text-center text-sm text-muted-foreground">{navigator.onLine ? "Loading history…" : "History needs an internet connection."}</p>
        )}
      </section>
    </div>
  );
}

function Detail({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
