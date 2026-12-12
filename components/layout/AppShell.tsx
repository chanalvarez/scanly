"use client";

import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { BottomNav } from "@/components/layout/BottomNav";
import { SyncManager } from "@/components/layout/SyncManager";
import { useSession } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";

const PUBLIC = ["/login", "/register"];

/** Chooses between the public (auth) layout and the signed-in layout with the bottom nav. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { status, offline } = useSession();
  const isPublic = PUBLIC.includes(pathname) || pathname.startsWith("/auth/");

  if (isPublic || !isSupabaseConfigured) {
    return <div className="mx-auto min-h-screen max-w-md">{children}</div>;
  }

  if (status !== "signed-in") {
    return (
      <div className="mx-auto flex min-h-screen max-w-md items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-md print:max-w-none">
      {offline && (
        <div className="bg-amber-500/15 px-4 py-1.5 text-center text-xs text-amber-400 print:hidden">
          Offline: showing your last synced data
        </div>
      )}
      <main className="pb-16 print:pb-0">{children}</main>
      <BottomNav />
      <SyncManager />
    </div>
  );
}
