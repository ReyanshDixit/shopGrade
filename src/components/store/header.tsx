"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { LogIn, Menu, ShieldCheck, ShoppingBag, Sparkles, UserRound, X } from "lucide-react";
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
  { href: "/products?tag=deal", label: "Deals" },
  { href: "/products?sort=newest", label: "New arrivals" },
  { href: "/products?category=electronics", label: "Electronics" },
  { href: "/products?category=fashion", label: "Fashion" },
  { href: "/products?category=home-kitchen", label: "Home & Kitchen" },
];

export function Header() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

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
        Free delivery on orders over ₹999 · Demo catalog with clearly simulated INR prices
      </div>
      <header className="sticky top-0 z-40 border-b border-[#e6e1d6] bg-white/95 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center gap-3 px-4 sm:px-6 lg:gap-5 lg:px-8">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
            aria-label="ShopGrade home"
          >
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-forest font-display text-lg font-extrabold text-lime"
              aria-hidden="true"
            >
              S
            </span>
            <span className="font-display text-[1.55rem] font-extrabold leading-none tracking-[-0.045em] text-ink">
              ShopGrade
            </span>
          </Link>

          <nav aria-label="Primary" className="ml-2 hidden items-center gap-0.5 xl:flex">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-cream hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <SearchBar className="ml-auto hidden w-full max-w-md min-w-0 flex-1 md:block" />

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <Link
              href="/assistant"
              aria-label="Shopping assistant"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-ink/75 transition-colors hover:bg-cream hover:text-ink sm:px-3"
            >
              <Sparkles className="h-4 w-4 text-moss" aria-hidden="true" />
              <span className="hidden lg:inline">Assistant</span>
            </Link>
            {canManage ? (
              <Link
                href="/admin"
                className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-cream hover:text-ink sm:inline-flex"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Admin
              </Link>
            ) : null}
            {user ? (
              <Link
                href="/account"
                className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-cream hover:text-ink sm:inline-flex"
              >
                <UserRound className="h-4 w-4" aria-hidden="true" />
                {user.name.split(" ")[0]}
              </Link>
            ) : (
              <Link
                href="/login"
                className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-cream hover:text-ink sm:inline-flex"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign in
              </Link>
            )}

            <Link
              href="/cart"
              aria-label={`Bag with ${itemCount} item${itemCount === 1 ? "" : "s"}`}
              className="relative inline-flex h-10 items-center gap-2 rounded-xl border border-[#e6e1d6] bg-white px-3 text-sm font-bold text-ink transition-colors hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
            >
              <ShoppingBag className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="hidden sm:inline">Bag</span>
              <span
                aria-live="polite"
                className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-forest px-1.5 text-[11px] font-bold text-lime"
              >
                {itemCount > 99 ? "99+" : itemCount}
              </span>
            </Link>

            <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
              <Dialog.Trigger asChild>
                <button
                  type="button"
                  aria-label="Open menu"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#e6e1d6] bg-white text-ink transition-colors hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest xl:hidden"
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm" />
                <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-[88%] max-w-sm flex-col gap-6 rounded-l-3xl bg-white p-6 shadow-soft">
                  <div className="flex items-center justify-between">
                    <Dialog.Title className="font-display text-xl font-bold tracking-[-0.03em]">
                      ShopGrade
                    </Dialog.Title>
                    <Dialog.Description className="sr-only">
                      Site navigation and account links
                    </Dialog.Description>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="Close menu"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cream text-ink transition-colors hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
                      >
                        <X className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </Dialog.Close>
                  </div>
                  <nav aria-label="Mobile" className="flex flex-col gap-0.5">
                    {NAV_LINKS.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileOpen(false)}
                        className="rounded-xl px-4 py-3 text-base font-semibold text-ink transition-colors hover:bg-cream"
                      >
                        {link.label}
                      </Link>
                    ))}
                    <Link
                      href="/assistant"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-4 py-3 text-base font-semibold text-moss transition-colors hover:bg-cream"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      Shopping assistant
                    </Link>
                    <Link
                      href="/policies"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-xl px-4 py-3 text-base font-semibold text-ink transition-colors hover:bg-cream"
                    >
                      Policies & help
                    </Link>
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
                        <Link
                          href="/cart"
                          onClick={() => setMobileOpen(false)}
                          className={buttonStyles({ variant: "secondary", className: "w-full" })}
                        >
                          View bag ({itemCount})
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
                          href={`/login?next=${encodeURIComponent(pathname === "/" ? "/account" : pathname)}`}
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
        <div className="px-4 pb-3 sm:px-6 md:hidden">
          <SearchBar />
        </div>
      </header>
    </>
  );
}
