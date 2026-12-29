import { forwardRef } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "icon";

const variantClasses: Record<Variant, string> = {
  primary: "bg-forest text-white hover:bg-moss active:bg-[#0b2f23]",
  accent: "bg-lime text-ink hover:bg-[#c7e657] active:bg-[#b7d64a]",
  secondary: "bg-white text-ink hover:bg-sand active:bg-line",
  ghost: "bg-transparent text-ink hover:bg-sand active:bg-line",
  danger: "bg-berry text-white hover:bg-[#84223c] active:bg-[#6e1c31]",
};

const sizeClasses: Record<Size, string> = {
  sm: "h-9 px-4 text-sm",
  md: "h-11 px-6 text-sm",
  lg: "h-13 px-7 text-base",
  icon: "h-11 w-11 p-0",
};

export function buttonStyles(options?: {
  variant?: Variant;
  size?: Size;
  className?: string;
}): string {
  const variant = options?.variant ?? "primary";
  const size = options?.size ?? "md";
  return cn(
    "inline-flex shrink-0 items-center justify-center gap-2 font-semibold tracking-[-0.01em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-cream disabled:cursor-not-allowed disabled:opacity-50",
    size === "icon" ? "rounded-full" : "rounded-[28px]",
    variantClasses[variant],
    sizeClasses[size],
    options?.className,
  );
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button({ className, variant = "primary", size = "md", type = "button", ...props }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        className={buttonStyles({ variant, size, className })}
        {...props}
      />
    );
  },
);
