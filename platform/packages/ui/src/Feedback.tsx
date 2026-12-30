import type { ReactNode } from "react";
import { cn } from "./cn";
import { IconCheck, IconAlert, IconShield, IconX } from "./icons";

export type CalloutTone = "info" | "warn" | "danger" | "success" | "brand";

export interface CalloutProps {
  tone?: CalloutTone;
  title?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}

function defaultIcon(tone: CalloutTone): ReactNode {
  if (tone === "success") return <IconCheck />;
  if (tone === "warn" || tone === "danger") return <IconAlert />;
  if (tone === "brand") return <IconShield />;
  return <IconShield />;
}

export function Callout({ tone = "info", title, icon, children, className }: CalloutProps) {
  return (
    <div className={cn("sg-callout", `sg-callout--${tone}`, className)} role={tone === "danger" ? "alert" : undefined}>
      <span className="sg-callout__icon" aria-hidden="true">
        {icon ?? defaultIcon(tone)}
      </span>
      <div>
        {title ? <p className="sg-callout__title">{title}</p> : null}
        {children ? <div>{children}</div> : null}
      </div>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span className="sg-row" role="status" aria-live="polite">
      <span className="sg-spinner" aria-hidden="true" />
      <span className="sg-small sg-muted">{label}</span>
    </span>
  );
}

export interface EmptyStateProps {
  title: string;
  text?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, text, icon, action }: EmptyStateProps) {
  return (
    <div className="sg-empty">
      <span className="sg-empty__icon" aria-hidden="true">
        {icon ?? <IconAlert />}
      </span>
      <p className="sg-empty__title">{title}</p>
      {text ? <p className="sg-empty__text">{text}</p> : null}
      {action ? <div className="sg-row">{action}</div> : null}
    </div>
  );
}

export function CloseIcon() {
  return <IconX />;
}
