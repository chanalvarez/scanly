"use client";

import Link from "next/link";
import { Loader2, ShieldAlert } from "lucide-react";
import { useSession } from "@/lib/auth";
import { Button } from "@/components/ui/button";

/**
 * Friendly guard for admin-only pages. This is only a UI convenience: the database (RLS and the
 * admin-only RPCs) refuses the same actions for staff, whatever the client does.
 */
export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { status, isAdmin } = useSession();
  if (status === "loading") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-8 text-center">
        <ShieldAlert className="h-12 w-12 text-muted-foreground/50" />
        <div>
          <h1 className="text-lg font-semibold">Admins only</h1>
          <p className="mt-1 text-sm text-muted-foreground">Ask an admin of your store if you need access to this page.</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/">Back to inventory</Link>
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}
