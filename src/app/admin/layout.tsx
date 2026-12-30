import Link from "next/link";
import type { Metadata } from "next";
import { AdminNav } from "@/components/admin/admin-nav";
import { LogoutButton } from "@/components/store/logout-button";
import { Badge } from "@/components/ui/badge";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Admin",
    template: "%s · ShopGrade Admin",
  },
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageRole(["ADMIN", "SELLER"], "/admin");

  return (
    <div className="min-h-screen bg-cream">
      <header className="border-b border-line bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/admin"
            className="flex items-center gap-2 font-display text-xl font-extrabold tracking-[-0.04em] text-ink"
          >
            shop<span className="text-moss">Grade</span>
            <span className="rounded-full bg-forest px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-lime">
              Admin
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-tight">{user.name}</p>
              <p className="text-xs text-muted">{user.email}</p>
            </div>
            <Badge tone={user.role === "ADMIN" ? "green" : "amber"}>{user.role}</Badge>
            <LogoutButton />
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-8 lg:px-8 lg:py-8">
        <aside className="lg:w-56 lg:shrink-0">
          <div className="rounded-[24px] bg-white p-3 lg:sticky lg:top-6">
            <AdminNav role={user.role} />
          </div>
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
