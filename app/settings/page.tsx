"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CloudUpload, Loader2, LogOut, RefreshCw, Settings, Sparkles, Store, User, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { isSupabaseConfigured } from "@/lib/supabase";
import { useSession } from "@/lib/auth";
import { useSettings } from "@/lib/use-settings";
import { flushQueue, getQueue, type FlushResult } from "@/lib/offline-queue";
import { clearCache, lastSynced as readLastSynced, writeCache } from "@/lib/offline-cache";
import { fetchCategories, fetchProducts, updateMyName, updateStoreDetails } from "@/lib/db";
import { loadSampleItems } from "@/lib/sample-data";
import { LIMITS, validateStoreDetails } from "@/lib/validation";

function reportFlush(r: FlushResult) {
  if (r.synced > 0) toast.success(`${r.synced} pending change${r.synced > 1 ? "s" : ""} synced`);
  if (r.failed > 0) toast.error(`${r.failed} change${r.failed > 1 ? "s" : ""} failed. Will retry when online.`);
  r.reasons.forEach((reason) => toast.warning("A change was rejected and dropped", { description: reason, duration: 8000 }));
  if (r.synced === 0 && r.failed === 0 && r.discarded === 0) toast.info("No pending changes to sync");
}

export default function SettingsPage() {
  const { settings, updateSettings } = useSettings();
  const { user, store, role, isAdmin, offline, signOut, refresh } = useSession();
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [loadingSamples, setLoadingSamples] = useState(false);

  useEffect(() => {
    const updateQueue = async () => setPendingCount((await getQueue()).length);
    void updateQueue();
    setIsOnline(navigator.onLine);
    void readLastSynced().then(setLastSynced);
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener("scanly-queue-change", updateQueue);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("scanly-queue-change", updateQueue);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const syncOfflineCache = async () => {
    if (!isSupabaseConfigured) return toast.error("Supabase is not configured.");
    if (!navigator.onLine) return toast.error("You're offline. Connect to the internet to refresh the offline copy.");
    if (syncing) return;
    setSyncing(true);
    const [p, c] = await Promise.all([fetchProducts(isAdmin), fetchCategories()]);
    if (!p.ok || !c.ok) {
      setSyncing(false);
      return toast.error("Sync failed: " + (!p.ok ? p.error : !c.ok ? c.error : ""));
    }
    const saved = await writeCache(p.data, c.data);
    setSyncing(false);
    if (!saved) return toast.error("Couldn't save the offline copy (browser storage is full or blocked).");
    setLastSynced(await readLastSynced());
    toast.success(`${p.data.length} items cached for offline use`);
  };

  const handlePendingSync = async () => {
    if (syncing || !isOnline) return;
    setSyncing(true);
    reportFlush(await flushQueue());
    setSyncing(false);
  };

  const handleOfflineToggle = async (checked: boolean) => {
    updateSettings({ offlineMode: checked });
    if (checked) await syncOfflineCache();
    else toast.info("Offline mode off");
  };

  const clearOfflineCopy = async () => {
    await clearCache();
    setLastSynced(null);
    toast.info("Offline copy cleared");
  };

  const loadSamples = async () => {
    setLoadingSamples(true);
    const r = await loadSampleItems();
    setLoadingSamples(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(r.added > 0 ? `Added ${r.added} sample items` : "Sample items are already loaded");
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-4 pt-6">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
          <Settings className="h-6 w-6 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
          <p className="text-sm text-muted-foreground">Scanly v2</p>
        </div>
        <div className="ml-auto">
          <Badge variant={isOnline ? "success" : "outline"} className="gap-1">
            {isOnline ? <><CheckCircle2 className="h-3 w-3" /> Online</> : <><WifiOff className="h-3 w-3" /> Offline</>}
          </Badge>
        </div>
      </div>

      {pendingCount > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/10">
          <CardContent className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <CloudUpload className="h-5 w-5 text-amber-400" />
              <div>
                <p className="font-medium text-amber-400">
                  {pendingCount} pending change{pendingCount > 1 ? "s" : ""}
                </p>
                <p className="text-xs text-amber-400/70">{isOnline ? "Ready to sync" : "Waiting for internet connection"}</p>
              </div>
            </div>
            <Button size="sm" variant="outline" className="border-amber-500/50 text-amber-400 hover:bg-amber-500/20" onClick={handlePendingSync} disabled={syncing || !isOnline}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing…" : "Sync now"}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <SectionTitle icon={<User className="h-4 w-4 text-primary" />}>Account</SectionTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <AccountForm key={user?.id} />
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd className="break-all font-medium">{user?.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Role</dt>
              <dd>
                <Badge variant={isAdmin ? "default" : "secondary"} className="capitalize">{role}</Badge>
              </dd>
            </div>
          </dl>
          {offline && <p className="text-xs text-amber-400">You&apos;re signed in from the offline copy. Your session will be verified when you reconnect.</p>}
          <Button variant="outline" onClick={() => void signOut()}>
            <LogOut className="mr-1.5 h-4 w-4" /> Sign out
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <SectionTitle icon={<Store className="h-4 w-4 text-primary" />}>Store</SectionTitle>
        </CardHeader>
        <CardContent>
          {isAdmin ? (
            <StoreForm key={store?.id} onSaved={refresh} />
          ) : (
            <dl className="flex flex-col gap-2 text-sm">
              <div><dt className="text-xs text-muted-foreground">Name</dt><dd className="font-medium">{store?.name}</dd></div>
              {store?.address && <div><dt className="text-xs text-muted-foreground">Address</dt><dd>{store.address}</dd></div>}
              {store?.contact && <div><dt className="text-xs text-muted-foreground">Contact</dt><dd>{store.contact}</dd></div>}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <SectionTitle icon={<Wifi className="h-4 w-4 text-primary" />}>Offline Mode</SectionTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Work without internet</p>
              <p className="text-xs text-muted-foreground">Stock changes are saved on this device and synced when back online</p>
            </div>
            <Switch checked={settings.offlineMode} onCheckedChange={handleOfflineToggle} aria-label="Offline mode" />
          </div>
          <div className="flex items-center justify-between rounded-lg bg-secondary px-3 py-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className={`h-4 w-4 ${lastSynced ? "text-emerald-400" : "text-muted-foreground"}`} />
              <p className="text-xs text-muted-foreground">{lastSynced ? `Inventory cached ${new Date(lastSynced).toLocaleString()}` : "Not yet cached"}</p>
            </div>
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={syncOfflineCache} disabled={syncing}>
              <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
              Refresh cache
            </Button>
          </div>
          {lastSynced && (
            <Button size="sm" variant="ghost" className="self-start text-xs text-muted-foreground" onClick={clearOfflineCopy}>
              Clear offline copy
            </Button>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Scanly also keeps a copy automatically while you use it. Adding or editing products, categories and team members needs a connection.
          </p>
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader className="pb-2">
            <SectionTitle icon={<Sparkles className="h-4 w-4 text-primary" />}>Sample data</SectionTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">Adds 17 demo products and a few categories so you can try scanning and labels. Safe to run more than once.</p>
            <Button variant="outline" onClick={loadSamples} disabled={loadingSamples}>
              {loadingSamples ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
              Load sample items
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      {icon}
      <CardTitle className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">{children}</CardTitle>
    </div>
  );
}

function AccountForm() {
  const { user, refresh } = useSession();
  const [name, setName] = useState(user?.fullName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = name.trim().replace(/\s+/g, " ");
    if (!v || v.length > LIMITS.fullName) return setError(`Name is required (up to ${LIMITS.fullName} characters).`);
    if (!navigator.onLine) return setError("You're offline. Connect to the internet to change your name.");
    if (!user) return;
    setBusy(true);
    setError(null);
    const r = await updateMyName(user.id, v);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast.success("Name updated");
    void refresh();
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <Field label="Your name" htmlFor="account-name" error={error}>
        <div className="flex gap-2">
          <Input id="account-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.fullName} />
          <Button type="submit" variant="outline" disabled={busy || name.trim() === user?.fullName}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </Button>
        </div>
      </Field>
    </form>
  );
}

function StoreForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const { store } = useSession();
  const [form, setForm] = useState({ store_name: store?.name ?? "", address: store?.address ?? "", contact_number: store?.contact ?? "" });
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) return;
    const c = validateStoreDetails(form);
    if (!c.ok) return setError({ field: c.field, message: c.error });
    if (!navigator.onLine) return setError({ field: "form", message: "You're offline. Connect to the internet to change store details." });
    setBusy(true);
    setError(null);
    const r = await updateStoreDetails(store.id, c.values);
    setBusy(false);
    if (!r.ok) return setError({ field: "form", message: r.error });
    toast.success("Store details saved");
    await onSaved();
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (f: string) => (error?.field === f ? error.message : null);
  return (
    <form onSubmit={save} className="flex flex-col gap-3" noValidate>
      <Field label="Store name" htmlFor="store-name" error={err("store_name")}>
        <Input id="store-name" value={form.store_name} onChange={set("store_name")} maxLength={LIMITS.storeName} />
      </Field>
      <Field label="Address" htmlFor="store-address" error={err("address")}>
        <Input id="store-address" value={form.address} onChange={set("address")} maxLength={LIMITS.address} />
      </Field>
      <Field label="Contact number" htmlFor="store-contact" error={err("contact_number")}>
        <Input id="store-contact" type="tel" value={form.contact_number} onChange={set("contact_number")} maxLength={LIMITS.contact} />
      </Field>
      {err("form") && <p role="alert" className="text-sm text-red-400">{err("form")}</p>}
      <Button type="submit" disabled={busy}>
        {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save store details
      </Button>
    </form>
  );
}
