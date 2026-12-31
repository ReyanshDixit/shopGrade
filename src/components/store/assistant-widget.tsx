"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { GradeAvatar } from "@/components/store/grade-identity";
import { AssistantChat } from "@/components/store/assistant-chat";

const COOKIE_CONSENT_KEY = "shopgrade_cookie_consent_v1";
const CONSENT_EVENT = "shopgrade:cookie-consent-changed";

/**
 * Floating Grade (ShopGrade Concierge) entry point. It stays hidden until the cookie
 * banner is answered so the two floating surfaces never overlap.
 */
export function AssistantWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [consentResolved, setConsentResolved] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const checkConsent = () => {
      try {
        setConsentResolved(Boolean(window.localStorage.getItem(COOKIE_CONSENT_KEY)));
      } catch {
        setConsentResolved(true);
      }
    };
    checkConsent();
    window.addEventListener(CONSENT_EVENT, checkConsent);
    window.addEventListener("storage", checkConsent);
    return () => {
      window.removeEventListener(CONSENT_EVENT, checkConsent);
      window.removeEventListener("storage", checkConsent);
    };
  }, []);

  if (pathname.startsWith("/assistant") || pathname.startsWith("/admin")) return null;
  if (!consentResolved) return null;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label="Open Grade, the ShopGrade Concierge"
          className="fixed bottom-5 right-5 z-40 inline-flex h-14 items-center gap-2 rounded-full bg-forest p-2 text-sm font-bold text-white shadow-soft transition-all hover:bg-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 sm:pr-5"
        >
          <span
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-lime text-ink"
            aria-hidden="true"
          >
            <GradeAvatar size={32} />
          </span>
          <span className="hidden sm:inline">Ask Grade</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-50 flex h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] border-t border-[#e6e1d6] bg-white shadow-soft focus:outline-none sm:inset-x-auto sm:bottom-5 sm:right-5 sm:h-[min(700px,calc(100dvh-2.5rem))] sm:w-[420px] sm:rounded-[28px] sm:border"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const target = event.currentTarget as unknown as HTMLElement | null;
            target?.querySelector("textarea")?.focus();
          }}
        >
          <Dialog.Title className="sr-only">Grade · ShopGrade Concierge</Dialog.Title>
          <Dialog.Description className="sr-only">
            Ask Grade about any product in the 2,000-product catalog across 13 aisles, shipping estimates, demo orders, policy answers or your own order status. Answers are grounded in ShopGrade data.
          </Dialog.Description>
          <AssistantChat mode="widget" onClose={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
