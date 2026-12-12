"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useSession } from "@/lib/auth";
import { useSettings } from "@/lib/use-settings";
import { fetchCategories, fetchProducts } from "@/lib/db";
import { applyQueue, lastSynced, readCache, readCachedCategories, writeCache } from "@/lib/offline-cache";
import type { Category, Product } from "@/types/inventory";

const byName = (a: Product, b: Product) => a.product_name.localeCompare(b.product_name);

/**
 * The store's products and categories.
 * Shows the IndexedDB copy immediately, then refreshes from the server. Pending offline stock
 * changes are layered on top, so the numbers on screen are always the numbers the user expects.
 */
export function useProducts() {
  const { store, isAdmin } = useSession();
  const { settings } = useSettings();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [synced, setSynced] = useState<string | null>(null);
  const mounted = useRef(true);
  const offlineModeRef = useRef(settings.offlineMode);
  offlineModeRef.current = settings.offlineMode;
  const storeId = store?.id ?? null;

  const loadFromCache = useCallback(async () => {
    const [cached, cats] = await Promise.all([readCache(), readCachedCategories()]);
    if (!mounted.current) return cached.length > 0;
    setProducts((await applyQueue(cached)).sort(byName));
    setCategories(cats);
    setSynced(await lastSynced());
    return cached.length > 0;
  }, []);

  const refresh = useCallback(async () => {
    if (!storeId) return;
    if (!isSupabaseConfigured || offlineModeRef.current || !navigator.onLine) {
      setFromCache(true);
      await loadFromCache();
      setLoading(false);
      return;
    }
    const [p, c] = await Promise.all([fetchProducts(isAdmin), fetchCategories()]);
    if (!mounted.current) return;
    if (p.ok && c.ok) {
      await writeCache(p.data, c.data);
      setProducts((await applyQueue(p.data)).sort(byName));
      setCategories(c.data);
      setSynced(await lastSynced());
      setFromCache(false);
      setError(null);
    } else {
      const failure = !p.ok ? p : !c.ok ? c : null;
      if (failure && failure.network) {
        setFromCache(true); // keep showing the cached copy
        setError(null);
      } else if (failure) {
        setError(failure.error);
      }
    }
    setLoading(false);
  }, [storeId, isAdmin, loadFromCache]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // initial load: cache first, then network
  useEffect(() => {
    if (!storeId) return;
    let cancelled = false;
    (async () => {
      const had = await loadFromCache();
      if (!cancelled && had) setLoading(false);
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [storeId, refresh, loadFromCache]);

  // keep fresh: reconnect, tab focus, finished syncs; pending changes just re-layer the cache
  useEffect(() => {
    const reload = () => void refresh();
    const relayer = () => void loadFromCache();
    const onVisible = () => document.visibilityState === "visible" && reload();
    window.addEventListener("online", reload);
    window.addEventListener("scanly-sync-complete", reload);
    window.addEventListener("scanly-queue-change", relayer);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", reload);
      window.removeEventListener("scanly-sync-complete", reload);
      window.removeEventListener("scanly-queue-change", relayer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, loadFromCache]);

  // Realtime: other devices' stock movements for THIS store. (Products themselves aren't published
  // because realtime payloads would include cost_price.)
  useEffect(() => {
    if (!storeId || !isSupabaseConfigured || settings.offlineMode) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`movements-${storeId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "stock_movements", filter: `store_id=eq.${storeId}` },
        () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => void refresh(), 400);
        }
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [storeId, settings.offlineMode, refresh]);

  /** Put one changed product into the list right away (after an edit/stock change). */
  const upsertLocal = useCallback((p: Product) => {
    setProducts((list) => [...list.filter((x) => x.product_id !== p.product_id), p].sort(byName));
  }, []);

  return { products, categories, loading, error, fromCache, lastSynced: synced, refresh, upsertLocal };
}
