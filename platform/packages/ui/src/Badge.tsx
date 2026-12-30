import type { HTMLAttributes, ReactNode } from "react";
import type { CheckImpact, CheckStatus, Grade } from "@shopgrade/core";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "brand" | "lime" | "pass" | "warn" | "fail" | "skip" | "solid-pass" | "solid-fail";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
}

export function Badge({ tone = "neutral", dot = false, className, children, ...rest }: BadgeProps) {
  return (
    <span className={cn("sg-badge", tone !== "neutral" && `sg-badge--${tone}`, className)} {...rest}>
      {dot ? <span className="sg-badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export const STATUS_LABELS: Record<CheckStatus, string> = {
  pass: "Passed",
  warn: "Needs work",
  fail: "Failed",
  skip: "Skipped",
};

const STATUS_TONES: Record<CheckStatus, BadgeTone> = {
  pass: "pass",
  warn: "warn",
  fail: "fail",
  skip: "skip",
};

export function StatusBadge({ status, label }: { status: CheckStatus; label?: string }) {
  return (
    <Badge tone={STATUS_TONES[status]} dot>
      {label ?? STATUS_LABELS[status]}
    </Badge>
  );
}

const IMPACT_LABELS: Record<CheckImpact, string> = {
  critical: "Critical impact",
  high: "High impact",
  medium: "Medium impact",
  low: "Low impact",
};

export function ImpactBadge({ impact }: { impact: CheckImpact }) {
  return <Badge tone={impact === "critical" || impact === "high" ? "brand" : "neutral"}>{IMPACT_LABELS[impact]}</Badge>;
}

export function GradePill({ grade }: { grade: Grade }) {
  return (
    <span className={cn("sg-grade", `sg-grade--${grade.toLowerCase()}`)} aria-label={`Grade ${grade}`}>
      {grade}
    </span>
  );
}
