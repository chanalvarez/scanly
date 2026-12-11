"use client";

import { useState } from "react";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { upsertCached } from "@/lib/offline-cache";
import { useSettings } from "@/lib/use-settings";
import { LIMITS, validateItemForm, friendlyDbError } from "@/lib/validation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import type { InventoryItem } from "@/types/inventory";

interface AddItemModalProps {
  onItemAdded: (item: InventoryItem) => void;
  /** Current list, used to catch duplicate SKUs/barcodes before hitting the database. */
  existingItems?: InventoryItem[];
}

const EMPTY_FORM = {
  name: "",
  sku: "",
  qr_code: "",
  stock_count: "",
  price: "",
};

export function AddItemModal({ onItemAdded, existingItems = [] }: AddItemModalProps) {
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return; // ignore double taps

    const result = validateItemForm(form, existingItems);
    if (!result.ok) {
      toast.error(result.error);
      document.getElementById(result.field)?.focus();
      return;
    }

    if (!isSupabaseConfigured) {
      toast.error("Supabase isn't configured. Add your keys to .env.local first.");
      return;
    }
    if (settings.offlineMode || !navigator.onLine) {
      toast.error("You're offline", {
        description: "Adding new products needs an internet connection. You can still edit stock offline.",
      });
      return;
    }

    setLoading(true);
    const { data, error } = await supabase
      .from("inventory")
      .insert(result.values)
      .select()
      .single();
    setLoading(false);

    if (error || !data) {
      toast.error(friendlyDbError(error));
      return;
    }

    const created = data as InventoryItem;
    upsertCached(created);
    toast.success(`"${created.name}" added to inventory!`);
    onItemAdded(created);
    setForm(EMPTY_FORM);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && setOpen(next)}>
      <DialogTrigger asChild>
        <Button size="icon" className="h-11 w-11 shrink-0 rounded-xl">
          <Plus className="h-5 w-5" />
          <span className="sr-only">Add item</span>
        </Button>
      </DialogTrigger>

      <DialogContent className="mx-4 max-w-sm rounded-xl">
        <DialogHeader>
          <DialogTitle>Add New Product</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">Product Name *</Label>
            <Input
              id="name"
              name="name"
              placeholder="e.g. Wireless Mouse"
              maxLength={LIMITS.name}
              autoComplete="off"
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sku">SKU *</Label>
            <Input
              id="sku"
              name="sku"
              placeholder="e.g. WM-001"
              maxLength={LIMITS.sku}
              autoCapitalize="characters"
              autoComplete="off"
              value={form.sku}
              onChange={handleChange}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="qr_code">Barcode *</Label>
            <Input
              id="qr_code"
              name="qr_code"
              placeholder="e.g. 4901234567890"
              maxLength={LIMITS.barcode}
              autoComplete="off"
              value={form.qr_code}
              onChange={handleChange}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stock_count">Initial Stock</Label>
              <Input
                id="stock_count"
                name="stock_count"
                type="number"
                min="0"
                max={LIMITS.maxStock}
                step="1"
                inputMode="numeric"
                placeholder="0"
                value={form.stock_count}
                onChange={handleChange}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="price">Price (₱)</Label>
              <Input
                id="price"
                name="price"
                type="number"
                min="0"
                max={LIMITS.maxPrice}
                step="0.01"
                inputMode="decimal"
                placeholder="0.00"
                value={form.price}
                onChange={handleChange}
              />
            </div>
          </div>

          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Adding…
                </>
              ) : (
                "Add Product"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
