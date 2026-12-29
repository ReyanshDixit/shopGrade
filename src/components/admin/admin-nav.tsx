"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Package, ReceiptText, Store } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/lib/auth/types";

export function AdminNav({ role }: { role: AppRole }) {
  const pathname = usePathname();
  const links = [
    ...(role === "ADMIN"
      ? [{ href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true }]
      : []),
    { href: "/admin/products", label: "Products", icon: Package, exact: false },
    ...(role === "ADMIN"
      ? [{ href: "/admin/orders", label: "Orders", icon: ReceiptText, exact: false }]
      : []),
  ];

  return (
    <nav aria-label="Admin" className="flex flex-wrap items-center gap-1.5 lg:flex-col lg:items-stretch">
      {links.map((link) => {
        const active = link.exact
          ? pathname === link.href
          : pathname === link.href || pathname.startsWith(`${link.href}/`);
        const Icon = link.icon;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors lg:rounded-2xl",
              active ? "bg-forest text-white" : "text-ink/80 hover:bg-sand hover:text-ink",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {link.label}
          </Link>
        );
      })}
      <Link
        href="/"
        className="inline-flex items-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-semibold text-ink/70 transition-colors hover:bg-sand hover:text-ink lg:mt-4 lg:rounded-2xl"
      >
        <Store className="h-4 w-4" aria-hidden="true" />
        View storefront
      </Link>
    </nav>
  );
}
