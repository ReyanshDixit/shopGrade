"use client";

import { Banknote, CreditCard, Smartphone, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const PAYMENT_METHOD_VALUES = ["card", "upi", "cod", "demo"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHOD_VALUES)[number];

const PAYMENT_OPTIONS: {
  value: PaymentMethodValue;
  title: string;
  description: string;
  Icon: LucideIcon;
}[] = [
  {
    value: "demo",
    title: "Demo payment",
    description: "Complete a simulated transaction without entering financial details. No money will be collected.",
    Icon: CreditCard,
  },
  {
    value: "card",
    title: "Card",
    description:
      "Visa, Mastercard, RuPay and more via Stripe's secure hosted checkout.",
    Icon: CreditCard,
  },
  {
    value: "upi",
    title: "UPI",
    description:
      "Google Pay, PhonePe, Paytm or any UPI app via Razorpay. Unavailable if Razorpay is not configured on this deployment.",
    Icon: Smartphone,
  },
  {
    value: "cod",
    title: "Cash on Delivery",
    description: "Pay in cash when your order arrives.",
    Icon: Banknote,
  },
];

export function PaymentMethodSelector({
  value,
  onChange,
  disabled = false,
  demoMode = true,
}: {
  value: PaymentMethodValue;
  onChange: (value: PaymentMethodValue) => void;
  disabled?: boolean;
  demoMode?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend
        id="payment-method-legend"
        className="font-display text-xl font-bold tracking-[-0.03em]"
      >
        Payment method
      </legend>
      <p className="mt-1 text-sm text-muted">
        Choose how you would like to pay for this order.
      </p>
      <div
        role="radiogroup"
        aria-labelledby="payment-method-legend"
        className="mt-5 grid gap-3"
      >
        {PAYMENT_OPTIONS.filter((option) => demoMode ? option.value === "demo" : option.value !== "demo").map(({ value: optionValue, title, description, Icon }) => {
          const selected = value === optionValue;
          const inputId = `payment-method-${optionValue}`;
          return (
            <label
              key={optionValue}
              htmlFor={inputId}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-2xl border bg-white p-4 transition-colors focus-within:ring-2 focus-within:ring-forest focus-within:ring-offset-2 focus-within:ring-offset-cream",
                selected
                  ? "border-forest bg-[#f4f8ef] shadow-[inset_0_0_0_1px_var(--color-forest)]"
                  : "border-[#e6e1d6] hover:border-moss/60",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                id={inputId}
                type="radio"
                name="paymentMethod"
                value={optionValue}
                checked={selected}
                onChange={() => onChange(optionValue)}
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-forest)] focus:outline-none"
              />
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-moss">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{title}</span>
                  {selected ? (
                    <span className="rounded-full bg-lime px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-ink">
                      Selected
                    </span>
                  ) : null}
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted">
                  {description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
