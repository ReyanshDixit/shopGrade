import { cn } from "@/lib/utils";

const toneClasses: Record<string, string> = {
  neutral: "bg-sand text-ink",
  green: "bg-[#dcefe4] text-forest",
  amber: "bg-[#fbefd2] text-[#7a5410]",
  red: "bg-[#f9dfe5] text-berry",
  lime: "bg-lime text-ink",
  dark: "bg-forest text-white",
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: keyof typeof toneClasses;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold tracking-[-0.01em]",
        toneClasses[tone] ?? toneClasses.neutral,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function orderStatusTone(
  status: string,
): keyof typeof toneClasses {
  switch (status) {
    case "PAID":
    case "DELIVERED":
      return "green";
    case "PROCESSING":
    case "SHIPPED":
      return "amber";
    case "DEMO_PLACED":
      return "lime";
    case "CANCELLED":
    case "REFUNDED":
      return "red";
    case "PAYMENT_PENDING":
    case "PENDING":
      return "neutral";
    default:
      return "neutral";
  }
}
