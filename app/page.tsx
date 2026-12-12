"use client";

import { Suspense } from "react";
import { Terminal } from "lucide-react";
import { InventoryList } from "@/components/dashboard/InventoryList";
import { isSupabaseConfigured } from "@/lib/supabase";

export default function DashboardPage() {
  if (!isSupabaseConfigured) return <SetupPrompt />;
  return (
    <div className="flex flex-col gap-4 px-4 pt-6">
      <Suspense>
        <InventoryList />
      </Suspense>
    </div>
  );
}

function SetupPrompt() {
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center gap-6 px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
        <Terminal className="h-8 w-8 text-primary" />
      </div>
      <div>
        <h2 className="text-xl font-bold">Connect Supabase</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Create a <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs">.env.local</code> file in the project root with your Supabase credentials to get started.
        </p>
      </div>
      <div className="w-full rounded-xl border border-border bg-card p-4 text-left font-mono text-xs text-muted-foreground">
        <p className="text-emerald-400"># .env.local</p>
        <p className="mt-1">NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co</p>
        <p>NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key</p>
        <p>NEXT_PUBLIC_APP_URL=https://your-app.vercel.app</p>
      </div>
      <p className="text-xs text-muted-foreground">
        Run <code className="rounded bg-secondary px-1 py-0.5 font-mono">supabase/schema.sql</code> in your Supabase SQL editor, then restart the dev server.
      </p>
    </div>
  );
}
