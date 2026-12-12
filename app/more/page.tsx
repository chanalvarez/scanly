"use client";

import Link from "next/link";
import { BarChart3, ChevronRight, History, Printer, Tags, Users } from "lucide-react";
import { RequireAdmin } from "@/components/layout/RequireAdmin";
import { PageHeader } from "@/components/layout/PageHeader";
import { useSession } from "@/lib/auth";

const LINKS = [
  { href: "/reports", label: "Reports", description: "Inventory value, margin, low stock, top movers", icon: BarChart3 },
  { href: "/labels", label: "Labels", description: "Print QR + barcode labels for your items", icon: Printer },
  { href: "/categories", label: "Categories", description: "Organise products into groups", icon: Tags },
  { href: "/movements", label: "Movements", description: "Full audit log of every stock change", icon: History },
  { href: "/team", label: "Team", description: "Members, roles and the store code", icon: Users },
] as const;

export default function MorePage() {
  const { store } = useSession();
  return (
    <RequireAdmin>
      <div className="flex flex-col gap-4 px-4 pt-6">
        <PageHeader title="Manage" subtitle={`Admin tools for ${store?.name ?? "your store"}`} />
        <ul className="flex flex-col gap-2">
          {LINKS.map(({ href, label, description, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 transition-colors hover:bg-accent/50 active:bg-accent">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Icon className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{label}</p>
                  <p className="truncate text-xs text-muted-foreground">{description}</p>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </RequireAdmin>
  );
}
