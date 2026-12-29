import Link from "next/link";
import { buttonStyles } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 py-20 text-center">
      <p className="font-display text-7xl font-extrabold tracking-[-0.05em] text-forest">404</p>
      <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
        This page has moved on
      </h1>
      <p className="mt-3 max-w-md text-sm text-muted">
        The page you were looking for does not exist or the product is no longer available.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link href="/" className={buttonStyles({})}>
          Back to home
        </Link>
        <Link href="/products" className={buttonStyles({ variant: "secondary" })}>
          Browse products
        </Link>
      </div>
    </div>
  );
}
