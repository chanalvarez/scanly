"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { RequireAdmin } from "@/components/layout/RequireAdmin";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useSession } from "@/lib/auth";
import { fetchMembers, rpcText, rpcVoid } from "@/lib/db";
import type { Member, Role } from "@/types/inventory";

export default function TeamPage() {
  return (
    <RequireAdmin>
      <Team />
    </RequireAdmin>
  );
}

function Team() {
  const { user } = useSession();
  const [members, setMembers] = useState<Member[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      setLoading(false);
      return setError("Team management needs an internet connection.");
    }
    const [m, c] = await Promise.all([fetchMembers(), rpcText("get_store_code")]);
    setLoading(false);
    if (!m.ok) return setError(m.error);
    setError(null);
    setMembers(m.data);
    if (c.ok) setCode(c.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Store code copied");
    } catch {
      toast.error("Couldn't copy. Select the code and copy it manually.");
    }
  };

  const regenerate = async () => {
    if (!window.confirm("Make a new store code? The old code stops working for new sign-ups. People already in your store are not affected.")) return;
    setRegenerating(true);
    const r = await rpcText("regenerate_store_code");
    setRegenerating(false);
    if (!r.ok) return toast.error(r.error);
    setCode(r.data);
    toast.success("New store code created");
  };

  const changeRole = async (m: Member, role: Role) => {
    setBusyId(m.user_id);
    const r = await rpcVoid("set_member_role", { p_user_id: m.user_id, p_role: role });
    setBusyId(null);
    if (!r.ok) return toast.error(r.error);
    toast.success(`${m.full_name} is now ${role}`);
    void load();
  };

  const toggleActive = async (m: Member) => {
    if (m.is_active && !window.confirm(`Deactivate ${m.full_name}? They will be signed out and can't use the store until reactivated.`)) return;
    setBusyId(m.user_id);
    const r = await rpcVoid("set_member_active", { p_user_id: m.user_id, p_active: !m.is_active });
    setBusyId(null);
    if (!r.ok) return toast.error(r.error);
    toast.success(m.is_active ? `${m.full_name} deactivated` : `${m.full_name} reactivated`);
    void load();
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-6">
      <PageHeader title="Team" subtitle="Who can use this store" backHref="/more" />

      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <div>
            <p className="text-xs text-muted-foreground">Store code</p>
            <p className="font-mono text-3xl font-bold tracking-wider" data-testid="store-code">{code ?? "—"}</p>
          </div>
          <p className="text-xs text-muted-foreground">Share this code so staff can join: they choose &quot;Join a store&quot; when they register. Staff can scan and change stock but can&apos;t edit products or see costs.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={copy} disabled={!code}>
              <Copy className="mr-1.5 h-4 w-4" /> Copy
            </Button>
            <Button variant="outline" onClick={regenerate} disabled={regenerating || !code}>
              {regenerating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />} Regenerate
            </Button>
          </div>
        </CardContent>
      </Card>

      <h2 className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">Members ({members.length})</h2>
      {loading ? (
        <Loader2 className="mx-auto mt-4 h-6 w-6 animate-spin text-primary" />
      ) : (
        <ul className="flex flex-col gap-2">
          {members.map((m) => {
            const me = m.user_id === user?.id;
            return (
              <li key={m.user_id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {m.full_name} {me && <span className="text-xs text-muted-foreground">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Badge variant={m.role === "admin" ? "default" : "secondary"} className="capitalize">{m.role}</Badge>
                    {!m.is_active && <Badge variant="outline">Inactive</Badge>}
                  </div>
                </div>
                {!me && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button size="sm" variant="outline" disabled={busyId === m.user_id} onClick={() => void changeRole(m, m.role === "admin" ? "staff" : "admin")}>
                      Make {m.role === "admin" ? "staff" : "admin"}
                    </Button>
                    <Button size="sm" variant={m.is_active ? "outline" : "default"} disabled={busyId === m.user_id} onClick={() => void toggleActive(m)}>
                      {m.is_active ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
