"use client";

import { useState, useEffect, useCallback } from "react";
import { Package, AlertCircle, WifiOff, RefreshCw, Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { SearchBar } from "@/components/dashboard/SearchBar";
import { InventoryRow } from "@/components/dashboard/InventoryRow";
import { AddItemModal } from "@/components/dashboard/AddItemModal";
import { EditItemModal } from "@/components/dashboard/EditItemModal";
import { useSettings } from "@/lib/use-settings";
import { getQueue, flushQueue } from "@/lib/offline-queue";
import { applyQueue, readCache, writeCache } from "@/lib/offline-cache";
import { loadSampleItems } from "@/lib/sample-data";
import { friendlyDbError } from "@/lib/validation";
import { formatPeso } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import type { InventoryItem } from "@/types/inventory";

const byName = (a: InventoryItem, b: InventoryItem) => a.name.localeCompare(b.name);

/** Add or replace an item by id, keeping the list sorted. Prevents duplicates (e.g. local add + realtime INSERT). */
function upsertSorted(list: InventoryItem[], item: InventoryItem): InventoryItem[] {
  const without = list.filter((i) => i.id !== item.id);
  return [...without, item].sort(byName);
}

/** Fetch the full list; queued offline edits are layered on top and a copy is cached for offline use. */
async function fetchInventory(): Promise<{ items: InventoryItem[] | null; error: string | null }> {
  const { data, error } = await supabase.from("inventory").select("*").order("name");
  if (error || !data) return { items: null, error: friendlyDbError(error) };
  const fresh = data as InventoryItem[];
  writeCache(fresh);
  return { items: applyQueue(fresh), error: null };
}

interface InventoryListProps {
  initialItems: InventoryItem[];
}

function StatCard({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card p-3">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${danger ? "text-red-400" : "text-foreground"}`}>
        {value}
      </p>
    </div>
  );
}

export function InventoryList({ initialItems }: InventoryListProps) {
  const [items, setItems] = useState<InventoryItem[]>(initialItems);
  const [search, setSearch] = useState("");
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const { settings } = useSettings();

  // Fetch fresh data from Supabase every time the dashboard mounts.
  // This ensures stock changes made in the scanner (on another page) are
  // always reflected when the user navigates back — regardless of router cache.
  useEffect(() => {
    setPendingCount(getQueue().length);
    if (!isSupabaseConfigured) return;

    let cancelled = false;
    fetchInventory().then(({ items: fresh, error }) => {
      if (cancelled) return;
      if (fresh) {
        setItems(fresh);
        setLoadError(null);
        return;
      }
      // Couldn't reach the server: fall back to the last offline copy instead of showing a blank list
      const cached = applyQueue(readCache());
      if (cached.length > 0) setItems((prev) => (prev.length > 0 ? prev : cached));
      setLoadError(error);
      if (navigator.onLine && error) toast.error(error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep pending count badge in sync whenever the queue changes
  useEffect(() => {
    const update = () => setPendingCount(getQueue().length);
    window.addEventListener("scanly-queue-change", update);
    return () => window.removeEventListener("scanly-queue-change", update);
  }, []);

  // Also refresh the list data whenever a queued change is flushed successfully
  useEffect(() => {
    const handleSync = async () => {
      if (!isSupabaseConfigured) return;
      const { items: fresh } = await fetchInventory();
      if (fresh) setItems(fresh);
    };
    window.addEventListener("scanly-sync-complete", handleSync);
    return () => window.removeEventListener("scanly-sync-complete", handleSync);
  }, []);

  // Supabase real-time subscription — reflects changes from scanner or other staff
  useEffect(() => {
    if (!isSupabaseConfigured || settings.offlineMode) return;

    const channel = supabase
      .channel("inventory-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventory" },
        (payload) => {
          const row = (payload.new ?? {}) as Partial<InventoryItem>;
          if (payload.eventType === "DELETE") {
            const oldId = (payload.old as Partial<InventoryItem> | null)?.id;
            if (oldId) setItems((prev) => prev.filter((item) => item.id !== oldId));
            return;
          }
          // Ignore malformed rows instead of crashing the list
          if (!row.id || typeof row.name !== "string" || typeof row.sku !== "string") return;
          const [incoming] = applyQueue([row as InventoryItem]); // keep unsynced local edits visible
          setItems((prev) => upsertSorted(prev, incoming));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [settings.offlineMode]);

  // Note: automatic upload of offline changes lives in <SyncManager /> (layout), so it also works
  // from the scanner page. When it finishes it fires "scanly-sync-complete", handled above.

  const handleManualSync = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const { synced, failed, discarded } = await flushQueue();
      if (synced > 0) toast.success(`${synced} change${synced > 1 ? "s" : ""} synced`);
      if (failed > 0) toast.error(`${failed} change${failed > 1 ? "s" : ""} couldn't sync — check your connection`);
      if (discarded > 0)
        toast.warning(`${discarded} change${discarded > 1 ? "s were" : " was"} rejected by the server and dropped.`);
      if (synced === 0 && failed === 0 && discarded === 0) toast.info("Nothing to sync");
      const { items: fresh } = await fetchInventory();
      if (fresh) setItems(fresh);
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing]);

  const handleLoadSamples = async () => {
    if (loadingSamples) return;
    setLoadingSamples(true);
    const result = await loadSampleItems();
    setLoadingSamples(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (result.added.length === 0) {
      toast.info("Sample items are already in your inventory.");
      return;
    }
    setItems((prev) => result.added.reduce(upsertSorted, prev));
    writeCache(result.added.reduce(upsertSorted, items));
    toast.success(`Added ${result.added.length} sample item${result.added.length > 1 ? "s" : ""}`);
  };

  const handleItemAdded = (newItem: InventoryItem) => {
    setItems((prev) => upsertSorted(prev, newItem));
  };

  const handleItemUpdated = (updated: InventoryItem) => {
    setItems((prev) => upsertSorted(prev, updated));
  };

  const handleRowClick = (item: InventoryItem) => {
    setEditItem(item);
    setEditOpen(true);
  };

  const lowStockCount = items.filter((i) => i.stock_count < settings.lowStockThreshold).length;
  const totalValue = items.reduce((sum, i) => sum + i.price * i.stock_count, 0);

  const query = search.trim().toLowerCase();
  const filtered = items.filter(
    (item) =>
      item.name.toLowerCase().includes(query) ||
      item.sku.toLowerCase().includes(query) ||
      item.qr_code.toLowerCase().includes(query)
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventory</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {items.length} {items.length === 1 ? "product" : "products"} total
          </p>
        </div>
        {lowStockCount > 0 && (
          <div className="flex items-center gap-1.5 rounded-full bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400">
            <AlertCircle className="h-3.5 w-3.5" />
            {lowStockCount} low stock
          </div>
        )}
      </div>

      {/* Pending offline changes banner */}
      {pendingCount > 0 && (
        <button
          onClick={handleManualSync}
          disabled={isSyncing}
          className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-left transition-colors hover:bg-amber-500/20"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 text-amber-400" />
            <p className="text-sm text-amber-400">
              <span className="font-semibold">{pendingCount} offline change{pendingCount > 1 ? "s" : ""}</span> pending sync
            </p>
          </div>
          <div className="flex items-center gap-1 text-xs text-amber-400">
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            {isSyncing ? "Syncing…" : "Tap to sync"}
          </div>
        </button>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {loadError}
            {items.length > 0 && " Showing the last saved copy."}
          </p>
        </div>
      )}

      {/* Stats row */}
      {items.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          <StatCard label="Total Items" value={items.length.toString()} />
          <StatCard label="Total Value" value={formatPeso(totalValue, 0)} />
          <StatCard label="Low Stock" value={lowStockCount.toString()} danger={lowStockCount > 0} />
        </div>
      )}

      {/* Search + Add */}
      <div className="flex items-center gap-2">
        <SearchBar value={search} onChange={setSearch} className="flex-1" />
        <AddItemModal onItemAdded={handleItemAdded} existingItems={items} />
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <Package className="h-12 w-12 text-muted-foreground/40" />
          <div>
            <p className="font-medium text-muted-foreground">
              {search ? "No results found" : "No inventory yet"}
            </p>
            <p className="text-sm text-muted-foreground/60">
              {search ? `No items match "${search}"` : "Add your first product to get started"}
            </p>
          </div>
          {!search && items.length === 0 && !loadError && (
            <Button variant="outline" onClick={handleLoadSamples} disabled={loadingSamples} className="gap-2">
              {loadingSamples ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Load sample items
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.map((item) => (
            <InventoryRow key={item.id} item={item} onClick={handleRowClick} />
          ))}
        </div>
      )}

      <EditItemModal
        item={editItem}
        open={editOpen}
        onOpenChange={setEditOpen}
        onItemUpdated={handleItemUpdated}
        existingItems={items}
      />
    </div>
  );
}
