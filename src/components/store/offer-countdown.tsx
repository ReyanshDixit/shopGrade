"use client";

import { useEffect, useState } from "react";
import { Timer } from "lucide-react";

/** Real-time countdown to the end of the current offer window (local midnight). */
export function OfferCountdown({ label = "Offer ends in" }: { label?: string }) {
  const [remaining, setRemaining] = useState<string | null>(null);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const end = new Date(now);
      end.setHours(23, 59, 59, 999);
      const diff = Math.max(0, end.getTime() - now.getTime());
      const h = Math.floor(diff / 3_600_000);
      const m = Math.floor((diff % 3_600_000) / 60_000);
      const s = Math.floor((diff % 60_000) / 1000);
      setRemaining(
        `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`,
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  if (!remaining) return null;
  return (
    <span
      role="timer"
      aria-label={`${label} ${remaining}`}
      className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"
    >
      <Timer className="h-3.5 w-3.5" aria-hidden="true" />
      {label} <span className="tabular-nums">{remaining}</span>
    </span>
  );
}
