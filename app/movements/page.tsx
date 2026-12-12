"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { RequireAdmin } from "@/components/layout/RequireAdmin";
import { PageHeader } from "@/components/layout/PageHeader";
import { MovementList } from "@/components/items/MovementList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field } from "@/components/ui/field";
import { useProducts } from "@/lib/use-products";
import { fetchMembers, fetchMovements, type MovementFilters, type MovementRow } from "@/lib/db";
import type { Member } from "@/types/inventory";

const PAGE_SIZE = 25;
const EXPORT_LIMIT = 20000;

/** Spreadsheet apps run text cells that start with = + - @ as formulas. Neutralise them. */
function csvText(value: string | null | undefined): string {
  let v = value ?? "";
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}

function toCsv(rows: MovementRow[]): string {
  const header = ["Date", "Product", "SKU", "Type", "Change", "Quantity after", "Remarks", "User"].join(",");
  const lines = rows.map((m) =>
    [
      csvText(new Date(m.created_at).toISOString()),
      csvText(m.products?.product_name),
      csvText(m.products?.sku),
      m.movement_type,
      m.quantity_change,
      m.quantity_after,
      csvText(m.remarks),
      csvText(m.users?.full_name ?? ""),
    ].join(",")
  );
  return [header, ...lines].join("\r\n");
}

export default function MovementsPage() {
  return (
    <RequireAdmin>
      <Movements />
    </RequireAdmin>
  );
}

function Movements() {
  const { products } = useProducts();
  const [members, setMembers] = useState<Member[]>([]);
  const [filters, setFilters] = useState<MovementFilters>({ type: "" });
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<MovementRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    void fetchMembers().then((r) => r.ok && setMembers(r.data));
  }, []);

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      setLoading(false);
      return setError("The movements log needs an internet connection.");
    }
    setLoading(true);
    const r = await fetchMovements(filters, page, PAGE_SIZE);
    setLoading(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setRows(r.data.rows);
    setTotal(r.data.total);
  }, [filters, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const setFilter = (patch: Partial<MovementFilters>) => {
    setPage(0);
    setFilters((f) => ({ ...f, ...patch }));
  };

  const exportCsv = async () => {
    if (!navigator.onLine) return toast.error("Exporting needs an internet connection.");
    setExporting(true);
    const all: MovementRow[] = [];
    for (let p = 0; all.length < EXPORT_LIMIT; p++) {
      const r = await fetchMovements(filters, p, 1000);
      if (!r.ok) {
        setExporting(false);
        return toast.error(r.error);
      }
      all.push(...r.data.rows);
      if (r.data.rows.length < 1000) break;
    }
    const blob = new Blob(["﻿" + toCsv(all)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `scanly-movements-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setExporting(false);
    toast.success(`Exported ${all.length} movement${all.length === 1 ? "" : "s"}`);
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-6">
      <PageHeader
        title="Movements"
        subtitle="Every stock change, newest first. Mistakes are fixed with a new adjustment."
        backHref="/more"
        actions={
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={exporting || total === 0}>
            {exporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />} CSV
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="mv-from">
          <Input id="mv-from" type="date" value={filters.from ?? ""} max={filters.to || undefined} onChange={(e) => setFilter({ from: e.target.value || undefined })} />
        </Field>
        <Field label="To" htmlFor="mv-to">
          <Input id="mv-to" type="date" value={filters.to ?? ""} min={filters.from || undefined} onChange={(e) => setFilter({ to: e.target.value || undefined })} />
        </Field>
        <Field label="Product" htmlFor="mv-product">
          <Select id="mv-product" value={filters.productId ?? ""} onChange={(e) => setFilter({ productId: e.target.value || undefined })}>
            <option value="">All products</option>
            {products.map((p) => (
              <option key={p.product_id} value={p.product_id}>{p.product_name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Type" htmlFor="mv-type">
          <Select id="mv-type" value={filters.type ?? ""} onChange={(e) => setFilter({ type: e.target.value as MovementFilters["type"] })}>
            <option value="">All types</option>
            <option value="stock_in">Stock in</option>
            <option value="stock_out">Stock out</option>
            <option value="adjustment">Adjustment</option>
          </Select>
        </Field>
        <Field label="User" htmlFor="mv-user" className="col-span-2">
          <Select id="mv-user" value={filters.userId ?? ""} onChange={(e) => setFilter({ userId: e.target.value || undefined })}>
            <option value="">Everyone</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.full_name}</option>
            ))}
          </Select>
        </Field>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>
      ) : loading ? (
        <Loader2 className="mx-auto mt-6 h-6 w-6 animate-spin text-primary" />
      ) : (
        <MovementList rows={rows} showProduct />
      )}

      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0 || loading}>
          <ChevronLeft className="mr-1 h-4 w-4" /> Prev
        </Button>
        <p className="text-xs text-muted-foreground">
          Page {page + 1} of {pages} · {total.toLocaleString("en-US")} total
        </p>
        <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page + 1 >= pages || loading}>
          Next <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
