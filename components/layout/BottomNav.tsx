"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ScanLine, Settings, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/auth";

const ADMIN_PAGES = ["/more", "/categories", "/movements", "/team", "/reports", "/labels"];

export function BottomNav() {
  const pathname = usePathname();
  const { isAdmin } = useSession();

  const navItems = [
    { href: "/", label: "Inventory", icon: LayoutDashboard, active: pathname === "/" || pathname.startsWith("/items") },
    { href: "/scan", label: "Scan", icon: ScanLine, active: pathname === "/scan" },
    ...(isAdmin
      ? [{ href: "/more", label: "Manage", icon: Shield, active: ADMIN_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/")) }]
      : []),
    { href: "/settings", label: "Settings", icon: Settings, active: pathname === "/settings" },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-background/95 backdrop-blur-sm safe-bottom print:hidden">
      <div className="mx-auto flex max-w-md items-center justify-around px-2">
        {navItems.map(({ href, label, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 px-3 py-2 text-xs font-medium transition-colors",
              active ? "text-primary" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className={cn("h-5 w-5 transition-transform", active && "scale-110")} strokeWidth={active ? 2.5 : 2} />
            <span>{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
