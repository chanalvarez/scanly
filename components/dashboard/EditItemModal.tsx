"use client";

import { useState, useEffect } from "react";
import { Loader2, Pencil, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { addToQueue } from "@/lib/offline-queue";
import { upsertCached } from "@/lib/offline-cache";
import {
  LIMITS,
  validateItemForm,
  friendlyDbError,
  isNetworkError,
  type ItemFields,
} from "@/lib/validation";
import { useSettings } from "@/lib/use-settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import type { InventoryItem } from "@/types/inventory";

interface EditItemModalProps {
  item: InventoryItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onItemUpdated: (item: InventoryItem) => void;
  /** Current list, used to catch duplicate SKUs/barcodes before hitting the database. */
  existingItems?: InventoryItem[];
}

const FIELD_IDS = {
  name: "edit-name",
  sku: "edit-sku",
  qr_code: "edit-qr",
  stock_count: "edit-stock",
  price: "edit-price",
} as const;

export function EditItemModal({
  item,
  open,
  onOpenChange,
  onItemUpdated,
  existingItems = [],
}: EditItemModalProps) {
  const { settings } = useSettings();
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    name: "",
    sku: "",
    qr_code: "",
    stock_count: "",
    price: "",
  });

  useEffect(() => {
    if (item) {
      setForm({
        name: item.name,
        sku: item.sku,
        qr_code: item.qr_code,
        stock_count: item.stock_count.toString(),
        price: item.price.toString(),
      });
    }
  }, [item]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const queueChange = (current: InventoryItem, fields: ItemFields) => {
    const saved = addToQueue({
      itemId: current.id,
      itemName: fields.name,
      payload: fields,
      timestamp: new Date().toISOString(),
    });
    if (!saved) {
      toast.error("Couldn't save this change offline (browser storage is full or blocked).");
      return false;
    }
    toast.info("Saved offline", {
      description: "Will sync automatically when back online",
      icon: <WifiOff className="h-4 w-4" />,
    });
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || loading) return;

    const result = validateItemForm(form, existingItems, item.id);
    if (!result.ok) {
      toast.error(result.error);
      document.getElementById(FIELD_IDS[result.field])?.focus();
      return;
    }
    const fields = result.values;

    const unchanged =
      fields.name === item.name &&
      fields.sku === item.sku &&
      fields.qr_code === item.qr_code &&
      fields.stock_count === item.stock_count &&
      fields.price === item.price;
    if (unchanged) {
      onOpenChange(false);
      return;
    }

    const optimisticItem: InventoryItem = {
      ...item,
      ...fields,
      updated_at: new Date().toISOString(),
    };

    // Offline (or Supabase not reachable by config): queue the change and update the UI right away
    if (settings.offlineMode || !navigator.onLine || !isSupabaseConfigured) {
      if (!queueChange(item, fields)) return;
      upsertCached(optimisticItem);
      onItemUpdated(optimisticItem);
      onOpenChange(false);
      return;
    }

    // Online: wait for the server so a rejected edit (e.g. duplicate SKU) is shown instead of lost
    setLoading(true);
    const { data, error } = await supabase
      .from("inventory")
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", item.id)
      .select()
      .maybeSingle();
    setLoading(false);

    if (error) {
      if (isNetworkError(error)) {
        // Connection dropped mid-request: keep the edit and sync later
        if (!queueChange(item, fields)) return;
        upsertCached(optimisticItem);
        onItemUpdated(optimisticItem);
        onOpenChange(false);
        return;
      }
      toast.error(friendlyDbError(error)); // keep the dialog open so the user can fix it
      return;
    }

    if (!data) {
      toast.error("This product no longer exists or can't be edited.");
      return;
    }

    const saved = data as InventoryItem;
    upsertCached(saved);
    onItemUpdated(saved);
    onOpenChange(false);
    toast.success(`"${saved.name}" updated`);
  };

  if (!item) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && onOpenChange(next)}>
      <DialogContent className="mx-4 max-w-sm rounded-xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-primary" />
            <DialogTitle>Edit Product</DialogTitle>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-name">Product Name *</Label>
            <Input
              id="edit-name"
              name="name"
              maxLength={LIMITS.name}
              autoComplete="off"
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-sku">SKU *</Label>
            <Input
              id="edit-sku"
              name="sku"
              maxLength={LIMITS.sku}
              autoCapitalize="characters"
              autoComplete="off"
              value={form.sku}
              onChange={handleChange}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-qr">Barcode *</Label>
            <Input
              id="edit-qr"
              name="qr_code"
              maxLength={LIMITS.barcode}
              autoComplete="off"
              value={form.qr_code}
              onChange={handleChange}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-stock">Stock Count</Label>
              <Input
                id="edit-stock"
                name="stock_count"
                type="number"
                min="0"
                max={LIMITS.maxStock}
                step="1"
                inputMode="numeric"
                value={form.stock_count}
                onChange={handleChange}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-price">Price (₱)</Label>
              <Input
                id="edit-price"
                name="price"
                type="number"
                min="0"
                max={LIMITS.maxPrice}
                step="0.01"
                inputMode="decimal"
                value={form.price}
                onChange={handleChange}
              />
            </div>
          </div>

          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
