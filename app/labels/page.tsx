"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2, Printer } from "lucide-react";
import { RequireAdmin } from "@/components/layout/RequireAdmin";
import { PageHeader } from "@/components/layout/PageHeader";
import { PrintPortal, type LabelLayout } from "@/components/labels/PrintPortal";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Field } from "@/components/ui/field";
import { useProducts } from "@/lib/use-products";
import { appBaseUrl, isLocalBaseUrl } from "@/lib/item-url";
import { renderLabelDataUrl } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Mode = "all" | "category" | "pick";

export default function LabelsPage() {
  return (
    <RequireAdmin>
      <Labels />
    </RequireAdmin>
  );
}

function Labels() {
  const { products, categories, loading } = useProducts();
  const [mode, setMode] = useState<Mode>("all");
  const [categoryId, setCategoryId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<LabelLayout>("a4");
  const [images, setImages] = useState<string[]>([]);
  const [rendering, setRendering] = useState(false);

  const active = useMemo(() => products.filter((p) => p.is_active), [products]);
  const selected = useMemo(() => {
    if (mode === "all") return active;
    if (mode === "category") return active.filter((p) => p.category_id === categoryId);
    return active.filter((p) => picked.has(p.product_id));
  }, [mode, active, categoryId, picked]);

  const MAX = 210;
  const limited = selected.slice(0, MAX);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    Promise.all(limited.map((p) => renderLabelDataUrl(p).catch(() => "")))
      .then((urls) => {
        if (cancelled) return;
        setImages(urls.filter(Boolean));
        setRendering(false);
      })
      .catch(() => !cancelled && setRendering(false));
    return () => {
      cancelled = true;
    };
    // limited is derived from `selected`; re-render labels only when the chosen products change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-6">
      <PageHeader title="Labels" subtitle="QR (opens the item) + barcode" backHref="/more" />

      {isLocalBaseUrl() && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            The QR codes point to <span className="font-mono">{appBaseUrl() || "localhost"}</span>, so printed labels won&apos;t open on other devices. Set <span className="font-mono">NEXT_PUBLIC_APP_URL</span> to your real web address first.
          </p>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1" role="tablist" aria-label="Which items">
        {([["all", "All"], ["category", "By category"], ["pick", "Pick items"]] as const).map(([m, label]) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("rounded-md px-2 py-2 text-sm font-medium", mode === m ? "bg-background shadow" : "text-muted-foreground")}>
            {label}
          </button>
        ))}
      </div>

      {mode === "category" && (
        <Field label="Category" htmlFor="label-category">
          <Select id="label-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Choose a category…</option>
            {categories.map((c) => (
              <option key={c.category_id} value={c.category_id}>{c.category_name}</option>
            ))}
          </Select>
        </Field>
      )}

      {mode === "pick" && (
        <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-card">
          {active.map((p) => (
            <li key={p.product_id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={picked.has(p.product_id)} onChange={() => toggle(p.product_id)} />
                <span className="min-w-0 flex-1 truncate text-sm">{p.product_name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <Field label="Layout" htmlFor="label-layout">
        <Select id="label-layout" value={layout} onChange={(e) => setLayout(e.target.value as LabelLayout)}>
          <option value="a4">A4 sheet (3 × 7 labels, 63.5 × 38.1 mm)</option>
          <option value="single">Single small label (50 × 30 mm)</option>
        </Select>
      </Field>

      <Button size="lg" disabled={loading || rendering || images.length === 0} onClick={() => window.print()}>
        {rendering ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
        Print {images.length > 0 ? `${images.length} label${images.length > 1 ? "s" : ""}` : "labels"}
      </Button>
      {selected.length > MAX && <p className="text-xs text-amber-400">Only the first {MAX} labels are printed at a time.</p>}
      {mode === "category" && !categoryId && <p className="text-xs text-muted-foreground">Pick a category to preview its labels.</p>}

      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2" data-testid="label-grid">
          {images.slice(0, 12).map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={src} alt={`Label ${i + 1}`} className="w-full rounded border border-border bg-white" />
          ))}
        </div>
      )}
      {images.length > 12 && <p className="text-center text-xs text-muted-foreground">Preview shows the first 12 of {images.length}.</p>}

      <PrintPortal layout={layout} images={images} />
    </div>
  );
}
