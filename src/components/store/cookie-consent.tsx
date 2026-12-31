"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "shopgrade_cookie_consent_v1";

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      setVisible(false);
    }
  }, []);

  function choose(value: "essential" | "analytics") {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Storage may be blocked in private mode; the banner simply hides for this session.
    }
    window.dispatchEvent(new Event("shopgrade:cookie-consent-changed"));
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Cookie preferences"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-3xl rounded-[28px] bg-forest p-5 text-cream shadow-soft sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm leading-6 text-cream/85">
          We use essential cookies for sign-in and your cart. With your consent we
          also use privacy-friendly analytics to improve the store. Read our{" "}
          <Link href="/privacy" className="font-semibold text-lime underline-offset-2 hover:underline">
            privacy policy
          </Link>
          .
        </p>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="accent" size="sm" onClick={() => choose("analytics")}>
            Accept analytics
          </Button>
          <Button variant="secondary" size="sm" onClick={() => choose("essential")}>
            Essential only
          </Button>
        </div>
      </div>
    </div>
  );
}
