"use client";

import { useState } from "react";
import { Loader2, Minus, Plus, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { useSession } from "@/lib/auth";
import { useSettings } from "@/lib/use-settings";
import { submitMovement } from "@/lib/stock";
import { validateMovement, LIMITS } from "@/lib/validation";
import type { MovementType, Product } from "@/types/inventory";

interface StockPanelProps {
  product: Product;
  onChanged: (updated: Product, type: MovementType) => void;
  /** Hide remarks and the adjustment section (used inside the scanner card). */
  compact?: boolean;
}

/** Stock in / Stock out (everyone) and Adjust stock (admins). Every change is an audited movement. */
export function StockPanel({ product, onChanged, compact = false }: StockPanelProps) {
  const { user, store, isAdmin } = useSession();
  const { settings } = useSettings();
  const [qty, setQty] = useState("1");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState<MovementType | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [newCount, setNewCount] = useState("");
  const [adjustRemarks, setAdjustRemarks] = useState("");
  const [adjustError, setAdjustError] = useState<{ field: string; message: string } | null>(null);

  const run = async (type: MovementType, quantity: number, note: string | null) => {
    if (!user || !store) return false;
    setBusy(type);
    const result = await submitMovement(product, type, quantity, note, { storeId: store.id, userId: user.id, offlineMode: settings.offlineMode });
    setBusy(null);
    if (result.status === "error") {
      toast.error(result.message);
      return false;
    }
    onChanged({ ...product, quantity_on_hand: result.quantityAfter }, type);
    if (result.status === "queued") {
      toast.info("Saved offline", { description: "Will sync automatically when you're back online.", icon: <WifiOff className="h-4 w-4" /> });
    } else {
      toast.success(type === "stock_in" ? `Stock in: now ${result.quantityAfter}` : type === "stock_out" ? `Stock out: now ${result.quantityAfter}` : `Adjusted: now ${result.quantityAfter}`);
    }
    return true;
  };

  const stockChange = async (type: "stock_in" | "stock_out") => {
    const check = validateMovement({ type, quantity: qty, remarks: compact ? "" : remarks, current: product.quantity_on_hand });
    if (!check.ok) return setError({ field: check.field, message: check.error });
    setError(null);
    if (await run(type, check.values.quantity, check.values.remarks)) {
      setQty("1");
      setRemarks("");
    }
  };

  const adjust = async () => {
    const raw = newCount.trim();
    if (!/^\d+$/.test(raw)) return setAdjustError({ field: "new", message: "Enter the real count as a whole number (0 or more)." });
    const target = Number(raw);
    if (target > LIMITS.maxStock) return setAdjustError({ field: "new", message: `Stock can't be more than ${LIMITS.maxStock.toLocaleString("en-US")}.` });
    const delta = target - product.quantity_on_hand;
    const check = validateMovement({ type: "adjustment", quantity: String(delta), remarks: adjustRemarks, current: product.quantity_on_hand });
    if (!check.ok) return setAdjustError({ field: check.field === "quantity" ? "new" : check.field, message: check.error });
    setAdjustError(null);
    if (await run("adjustment", check.values.quantity, check.values.remarks)) {
      setAdjustOpen(false);
      setNewCount("");
      setAdjustRemarks("");
    }
  };

  const step = (d: number) => {
    const n = /^\d+$/.test(qty.trim()) ? Number(qty) : 0;
    setQty(String(Math.max(1, Math.min(LIMITS.maxStock, n + d))));
  };

  const disabled = busy !== null || !product.is_active;
  const delta = /^\d+$/.test(newCount.trim()) ? Number(newCount) - product.quantity_on_hand : null;

  return (
    <div className="flex flex-col gap-3">
      {!product.is_active && <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-muted-foreground">This item is inactive, so its stock can&apos;t be changed.</p>}

      <Field label="Quantity" htmlFor="stock-qty" error={error?.field === "quantity" ? error.message : null}>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" aria-label="Decrease quantity" onClick={() => step(-1)} disabled={disabled}>
            <Minus className="h-4 w-4" />
          </Button>
          <Input id="stock-qty" inputMode="numeric" className="text-center text-lg font-semibold tabular-nums" value={qty} onChange={(e) => setQty(e.target.value)} disabled={disabled} />
          <Button type="button" variant="outline" size="icon" aria-label="Increase quantity" onClick={() => step(1)} disabled={disabled}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </Field>

      {!compact && (
        <Field label="Remarks (optional)" htmlFor="stock-remarks" error={error?.field === "remarks" ? error.message : null}>
          <Input id="stock-remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={LIMITS.remarks} placeholder="e.g. delivery from supplier" disabled={disabled} />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" size="lg" onClick={() => stockChange("stock_out")} disabled={disabled || product.quantity_on_hand === 0}>
          {busy === "stock_out" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Minus className="mr-1.5 h-4 w-4" />} Stock out
        </Button>
        <Button size="lg" onClick={() => stockChange("stock_in")} disabled={disabled}>
          {busy === "stock_in" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />} Stock in
        </Button>
      </div>

      {isAdmin && !compact && product.is_active && (
        <div className="border-t border-border pt-3">
          {!adjustOpen ? (
            <Button variant="ghost" className="w-full" onClick={() => { setAdjustOpen(true); setNewCount(String(product.quantity_on_hand)); }}>
              Adjust stock (count correction)
            </Button>
          ) : (
            <div className="flex flex-col gap-3">
              <Field
                label="Actual count"
                htmlFor="adjust-count"
                error={adjustError?.field === "new" ? adjustError.message : null}
                hint={delta !== null && delta !== 0 ? `Change: ${delta > 0 ? "+" : ""}${delta} (from ${product.quantity_on_hand})` : `Currently ${product.quantity_on_hand} in the system.`}
              >
                <Input id="adjust-count" inputMode="numeric" value={newCount} onChange={(e) => setNewCount(e.target.value)} disabled={busy !== null} />
              </Field>
              <Field label="Reason (required)" htmlFor="adjust-remarks" error={adjustError?.field === "remarks" ? adjustError.message : null}>
                <Input id="adjust-remarks" value={adjustRemarks} onChange={(e) => setAdjustRemarks(e.target.value)} maxLength={LIMITS.remarks} placeholder="e.g. stock count, damaged, expired" disabled={busy !== null} />
              </Field>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => { setAdjustOpen(false); setAdjustError(null); }} disabled={busy !== null}>
                  Cancel
                </Button>
                <Button className="flex-1" onClick={adjust} disabled={busy !== null}>
                  {busy === "adjustment" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Apply adjustment
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
