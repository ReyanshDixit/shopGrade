"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { LogIn, Menu, ShieldCheck, ShoppingBag, UserRound, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type { CartDto } from "@/lib/services/cart-service";
import type { AppRole } from "@/lib/auth/types";
import { buttonStyles } from "@/components/ui/button";
import { SearchBar } from "@/components/store/search-bar";

interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: AppRole;
}

const NAV_LINKS = [
  { href: "/products", label: "Shop all" },
  { href: "/products?sort=newest", label: "New in" },
  { href: "/products?category=electronics", label: "Electronics" },
  { href: "/products?category=fashion", label: "Fashion" },
];

export function Header() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const { data: user } = useQuery<SessionUser | null>({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        const data = await apiFetch<{ user: SessionUser }>("/api/auth/me");
        return data.user;
      } catch {
        return null;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  const { data: cart } = useQuery<CartDto>({
    queryKey: ["cart"],
    queryFn: async () => (await apiFetch<{ cart: CartDto }>("/api/cart")).cart,
    staleTime: 15_000,
  });

  const itemCount = cart?.itemCount ?? 0;
  const canManage = user?.role === "ADMIN" || user?.role === "SELLER";

  return (
    <>
      <div className="bg-forest px-4 py-2 text-center text-xs font-medium tracking-[0.01em] text-cream/90">
        Product source labels identify simulated and unverified catalog records
      </div>
      <header className="sticky top-0 z-40 bg-cream/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center gap-3 px-4 sm:px-6 lg:gap-6 lg:px-8">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-1 font-display text-[1.55rem] font-extrabold tracking-[-0.045em] text-ink"
            aria-label="shopGrade home"
          >
            shop
            <span className="inline-flex items-center gap-1 text-moss">
              Grade
              <span className="inline-block h-2 w-2 rounded-full bg-lime ring-2 ring-forest" aria-hidden="true" />
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full px-3 py-2 text-sm font-medium text-ink/80 transition-colors hover:bg-sand hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <SearchBar className="hidden min-w-0 flex-1 md:block" />

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            {canManage ? (
              <Link
                href="/admin"
                className="hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-ink/80 transition-colors hover:bg-sand hover:text-ink sm:inline-flex"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Admin
              </Link>
            ) : null}
            {user ? (
              <Link
                href="/account"
                className="hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-ink/80 transition-colors hover:bg-sand hover:text-ink sm:inline-flex"
              >
                <UserRound className="h-4 w-4" aria-hidden="true" />
                {user.name.split(" ")[0]}
              </Link>
            ) : (
              <Link
                href="/login"
                className="hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-ink/80 transition-colors hover:bg-sand hover:text-ink sm:inline-flex"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign in
              </Link>
            )}

            <Link
              href="/cart"
              aria-label={`Cart with ${itemCount} item${itemCount === 1 ? "" : "s"}`}
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
            >
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              {itemCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1 text-[11px] font-bold text-lime">
                  {itemCount > 99 ? "99+" : itemCount}
                </span>
              ) : null}
            </Link>

            <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
              <Dialog.Trigger asChild>
                <button
                  type="button"
                  aria-label="Open menu"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest lg:hidden"
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm" />
                <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-[88%] max-w-sm flex-col gap-6 rounded-l-[32px] bg-cream p-6 shadow-soft">
                  <div className="flex items-center justify-between">
                    <Dialog.Title className="font-display text-xl font-bold tracking-[-0.03em]">
                      Menu
                    </Dialog.Title>
                    <Dialog.Description className="sr-only">
                      Site navigation and account links
                    </Dialog.Description>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="Close menu"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink transition-colors hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
                      >
                        <X className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </Dialog.Close>
                  </div>
                  <SearchBar />
                  <nav aria-label="Mobile" className="flex flex-col gap-1">
                    {NAV_LINKS.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileOpen(false)}
                        className="rounded-2xl px-4 py-3 text-base font-semibold text-ink transition-colors hover:bg-sand"
                      >
                        {link.label}
                      </Link>
                    ))}
                  </nav>
                  <div className="mt-auto flex flex-col gap-3">
                    {user ? (
                      <>
                        <Link
                          href="/account"
                          onClick={() => setMobileOpen(false)}
                          className={buttonStyles({ variant: "primary", className: "w-full" })}
                        >
                          My account
                        </Link>
                        {canManage ? (
                          <Link
                            href="/admin"
                            onClick={() => setMobileOpen(false)}
                            className={buttonStyles({ variant: "secondary", className: "w-full" })}
                          >
                            Admin dashboard
                          </Link>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <Link
                          href={`/login?next=${encodeURIComponent(pathname)}`}
                          onClick={() => setMobileOpen(false)}
                          className={buttonStyles({ variant: "primary", className: "w-full" })}
                        >
                          Sign in
                        </Link>
                        <Link
                          href="/register"
                          onClick={() => setMobileOpen(false)}
                          className={buttonStyles({ variant: "secondary", className: "w-full" })}
                        >
                          Create account
                        </Link>
                      </>
                    )}
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </div>
        <div className="px-4 pb-3 md:hidden">
          <SearchBar />
        </div>
      </header>
    </>
  );
}
