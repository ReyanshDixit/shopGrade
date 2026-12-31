import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { buttonStyles } from "@/components/ui/button";

export default function ForbiddenPage() {
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center px-4 py-16 text-center">
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-sand text-berry">
        <ShieldAlert className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-moss">403 · Forbidden</p>
      <h1 className="mt-2 font-display text-3xl font-extrabold tracking-[-0.04em] text-ink">
        You don&apos;t have access to this page
      </h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-muted">
        This area is limited to ShopGrade administrators and sellers. If you think this is a
        mistake, ask an administrator to check your role.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/dashboard" className={buttonStyles({ variant: "primary" })}>
          Back to dashboard
        </Link>
        <Link href="/" className={buttonStyles({ variant: "secondary" })}>
          Go to storefront
        </Link>
      </div>
    </main>
  );
}
