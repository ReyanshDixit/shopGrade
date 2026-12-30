import type { WorkspacePlan } from "@shopgrade/core";

export type PlanId = WorkspacePlan["id"];

export interface PlanLimits {
  auditsPerMonth: number;
  aiReviewsPerMonth: number;
  seats: number;
  whiteLabel: boolean;
}

export const PLANS: Record<PlanId, WorkspacePlan> = {
  free: {
    id: "free",
    name: "Free",
    priceMonthlyUsd: 0,
    auditLimitPerMonth: 5,
    seats: 1,
    features: [
      "5 audits per month",
      "Local-first history in the browser",
      "All 28 storefront checks",
      "Shareable report links (30-day expiry)",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceMonthlyUsd: 19,
    auditLimitPerMonth: 100,
    seats: 3,
    features: [
      "100 audits per month",
      "AI-assisted review with consent",
      "Priority URL proxy queue",
      "Share links up to 90 days",
      "Workspace annotations",
    ],
  },
  agency: {
    id: "agency",
    name: "Agency",
    priceMonthlyUsd: 79,
    auditLimitPerMonth: 1000,
    seats: 15,
    features: [
      "1,000 audits per month",
      "White-label shared reports",
      "Shared workspace annotations",
      "Share links up to 365 days",
      "Priority support",
    ],
  },
};

export const PLAN_ORDER: readonly PlanId[] = ["free", "pro", "agency"];

export const AI_REVIEW_LIMITS: Record<PlanId, number> = {
  free: 5,
  pro: 100,
  agency: 500,
};

export const SHARE_EXPIRY_DAYS: Record<PlanId, number> = {
  free: 30,
  pro: 90,
  agency: 365,
};

export function planFor(id: string | null | undefined): WorkspacePlan {
  if (id === "pro" || id === "agency" || id === "free") return PLANS[id];
  return PLANS.free;
}

export function isPlanId(value: string): value is PlanId {
  return value === "free" || value === "pro" || value === "agency";
}

export function limitsFor(id: PlanId): PlanLimits {
  const plan = PLANS[id];
  return {
    auditsPerMonth: plan.auditLimitPerMonth,
    aiReviewsPerMonth: AI_REVIEW_LIMITS[id],
    seats: plan.seats,
    whiteLabel: id === "agency",
  };
}
