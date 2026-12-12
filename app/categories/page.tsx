"use client";

import { useMemo, useState } from "react";
import { Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { RequireAdmin } from "@/components/layout/RequireAdmin";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/lib/auth";
import { useProducts } from "@/lib/use-products";
import { createCategory, deleteCategory, renameCategory } from "@/lib/db";
import { LIMITS, validateCategoryName } from "@/lib/validation";

export default function CategoriesPage() {
  return (
    <RequireAdmin>
      <Categories />
    </RequireAdmin>
  );
}

function Categories() {
  const { store } = useSession();
  const { categories, products, loading, refresh } = useProducts();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    products.forEach((p) => p.category_id && m.set(p.category_id, (m.get(p.category_id) ?? 0) + 1));
    return m;
  }, [products]);

  const needOnline = () => {
    if (navigator.onLine) return true;
    toast.error("You're offline. Changing categories needs an internet connection.");
    return false;
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store || busy || !needOnline()) return;
    const c = validateCategoryName(name, categories.map((x) => x.category_name));
    if (!c.ok) return setError(c.error);
    setBusy(true);
    setError(null);
    const r = await createCategory(store.id, c.values.name);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setName("");
    toast.success("Category added");
    void refresh();
  };

  const saveRename = async (id: string) => {
    if (!needOnline()) return;
    const c = validateCategoryName(editName, categories.filter((x) => x.category_id !== id).map((x) => x.category_name));
    if (!c.ok) return setEditError(c.error);
    const r = await renameCategory(id, c.values.name);
    if (!r.ok) return setEditError(r.error);
    setEditingId(null);
    setEditError(null);
    toast.success("Category renamed");
    void refresh();
  };

  const remove = async (id: string, label: string) => {
    if (!needOnline()) return;
    const n = counts.get(id) ?? 0;
    const ok = window.confirm(n > 0 ? `Delete "${label}"? Its ${n} product${n > 1 ? "s" : ""} will stay, but have no category.` : `Delete "${label}"?`);
    if (!ok) return;
    const r = await deleteCategory(id);
    if (!r.ok) return toast.error(r.error);
    toast.success("Category deleted");
    void refresh();
  };

  return (
    <div className="flex flex-col gap-4 px-4 pt-6">
      <PageHeader title="Categories" subtitle="Group your products" backHref="/more" />

      <form onSubmit={add} className="flex flex-col gap-2" noValidate>
        <div className="flex gap-2">
          <Input aria-label="New category name" placeholder="New category, e.g. Drinks" value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.categoryName} />
          <Button type="submit" disabled={busy} className="shrink-0">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Add
          </Button>
        </div>
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      </form>

      {loading ? (
        <Loader2 className="mx-auto mt-8 h-6 w-6 animate-spin text-primary" />
      ) : categories.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No categories yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
          {categories.map((c) => (
            <li key={c.category_id} className="flex items-center gap-2 px-3 py-2.5">
              {editingId === c.category_id ? (
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex gap-1">
                    <Input aria-label="Category name" autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={LIMITS.categoryName} onKeyDown={(e) => e.key === "Enter" && void saveRename(c.category_id)} />
                    <Button size="icon" variant="ghost" aria-label="Save" onClick={() => void saveRename(c.category_id)}><Check className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label="Cancel" onClick={() => { setEditingId(null); setEditError(null); }}><X className="h-4 w-4" /></Button>
                  </div>
                  {editError && <p role="alert" className="text-xs text-red-400">{editError}</p>}
                </div>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{c.category_name}</p>
                    <p className="text-xs text-muted-foreground">{counts.get(c.category_id) ?? 0} products</p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label={`Rename ${c.category_name}`} onClick={() => { setEditingId(c.category_id); setEditName(c.category_name); setEditError(null); }}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${c.category_name}`} onClick={() => void remove(c.category_id, c.category_name)}>
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
