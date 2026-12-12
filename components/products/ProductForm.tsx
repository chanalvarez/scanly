"use client";

import { useMemo, useState } from "react";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Field } from "@/components/ui/field";
import { BarcodeView } from "@/components/items/BarcodeView";
import { checkBarcode, generateInternalEan13 } from "@/lib/barcodes";
import { createProduct, updateProduct } from "@/lib/db";
import { useSession } from "@/lib/auth";
import { LIMITS, validateProductForm, type ProductFormValues } from "@/lib/validation";
import type { Category, Product } from "@/types/inventory";

interface ProductFormProps {
  /** Existing product when editing; omit to add a new one. */
  product?: Product;
  categories: Category[];
  /** All products in the store, for the duplicate barcode/SKU check (works offline too). */
  existing: Product[];
  prefillBarcode?: string;
  onSaved: (product: Product) => void;
  onCancel?: () => void;
}

function initialValues(product: Product | undefined, prefillBarcode: string | undefined): ProductFormValues {
  return {
    product_name: product?.product_name ?? "",
    sku: product?.sku ?? "",
    barcode: product?.barcode ?? prefillBarcode ?? "",
    unit_price: product ? String(product.unit_price) : "",
    cost_price: product?.cost_price != null ? String(product.cost_price) : "",
    reorder_level: product ? String(product.reorder_level) : "10",
    category_id: product?.category_id ?? "",
    opening_stock: "",
  };
}

export function ProductForm({ product, categories, existing, prefillBarcode, onSaved, onCancel }: ProductFormProps) {
  const { store } = useSession();
  const [form, setForm] = useState<ProductFormValues>(() => initialValues(product, prefillBarcode));
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = Boolean(product);
  const set = (k: keyof ProductFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (f: string) => (error?.field === f ? error.message : null);
  const barcodeWarning = checkBarcode(form.barcode).warning;
  const takenBarcodes = useMemo(() => existing.map((p) => p.barcode), [existing]);

  const generate = () => {
    try {
      setForm((f) => ({ ...f, barcode: generateInternalEan13(takenBarcodes) }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't generate a barcode.");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !store) return;
    const check = validateProductForm(form, existing, product?.product_id);
    if (!check.ok) return setError({ field: check.field, message: check.error });
    if (!navigator.onLine) {
      return setError({ field: "form", message: "You're offline. Adding or editing products needs an internet connection." });
    }
    setBusy(true);
    setError(null);
    const res = product ? await updateProduct(product.product_id, check.values) : await createProduct(store.id, check.values);
    setBusy(false);
    if (!res.ok) return setError({ field: "form", message: res.error });
    toast.success(product ? "Item updated" : `Added ${res.data.product_name}`);
    onSaved(product ? { ...res.data, quantity_on_hand: product.quantity_on_hand } : res.data);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="Product name" htmlFor="pf-name" error={err("product_name")}>
        <Input id="pf-name" value={form.product_name} onChange={set("product_name")} maxLength={LIMITS.productName} autoFocus={!editing} />
      </Field>

      <Field label="Category" htmlFor="pf-category">
        <Select id="pf-category" value={form.category_id} onChange={set("category_id")}>
          <option value="">No category</option>
          {categories.map((c) => (
            <option key={c.category_id} value={c.category_id}>
              {c.category_name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Barcode" htmlFor="pf-barcode" error={err("barcode")} hint="Scan or type the manufacturer barcode, or generate an internal one.">
        <div className="flex gap-2">
          <Input id="pf-barcode" value={form.barcode} onChange={set("barcode")} maxLength={LIMITS.barcode} inputMode="text" autoComplete="off" />
          <Button type="button" variant="outline" onClick={generate} className="shrink-0 gap-1.5">
            <Wand2 className="h-4 w-4" /> Generate
          </Button>
        </div>
        <BarcodeView value={form.barcode} testId="barcode-preview" className="mt-1" />
        {barcodeWarning && (
          <p role="status" className="text-xs text-amber-400">
            {barcodeWarning}
          </p>
        )}
      </Field>

      <Field label="SKU (optional)" htmlFor="pf-sku" error={err("sku")}>
        <Input id="pf-sku" value={form.sku} onChange={set("sku")} maxLength={LIMITS.sku} className="uppercase" autoCapitalize="characters" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Price (₱)" htmlFor="pf-price" error={err("unit_price")}>
          <Input id="pf-price" inputMode="decimal" value={form.unit_price} onChange={set("unit_price")} placeholder="0.00" />
        </Field>
        <Field label="Cost (₱, optional)" htmlFor="pf-cost" error={err("cost_price")}>
          <Input id="pf-cost" inputMode="decimal" value={form.cost_price} onChange={set("cost_price")} placeholder="0.00" />
        </Field>
        <Field label="Reorder level" htmlFor="pf-reorder" error={err("reorder_level")} hint="Low stock at or below this.">
          <Input id="pf-reorder" inputMode="numeric" value={form.reorder_level} onChange={set("reorder_level")} />
        </Field>
        {!editing && (
          <Field label="Opening stock" htmlFor="pf-opening" error={err("opening_stock")}>
            <Input id="pf-opening" inputMode="numeric" value={form.opening_stock} onChange={set("opening_stock")} placeholder="0" />
          </Field>
        )}
      </div>

      {err("form") && (
        <p role="alert" className="text-sm text-red-400">
          {err("form")}
        </p>
      )}

      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="outline" className="flex-1" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="flex-1" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {editing ? "Save changes" : "Add product"}
        </Button>
      </div>
    </form>
  );
}
