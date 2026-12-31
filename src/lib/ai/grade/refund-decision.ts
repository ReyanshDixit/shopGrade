/**
 * Deterministic refund decision protocol (contract implementation).
 *
 * This module is PURE: it performs no database reads/writes, no payment
 * provider calls and no mutations of any kind. It exists so that a future
 * authorised server-side refund service can base decisions on one auditable
 * decision table. Grade and any LLM may only *explain* an already-made
 * decision; they must never decide eligibility or change financial state.
 *
 * Business rules that are not yet approved by the shop owner are modelled as
 * explicit, parameterised inputs (window days/hours, fee amounts, threshold).
 * The high-value threshold constant below is HYPOTHETICAL (see
 * docs/policy-audit/REFUND-DECISION-TABLE.md) and is NOT active shop policy.
 */

export const REFUND_DECISION_PROTOCOL_VERSION = "refund-protocol-v1";

/** Hypothetical amount-based approval boundary: ₹1,000.00 in integer paise. */
export const HYPOTHETICAL_HIGH_VALUE_THRESHOLD_MINOR = 100_000;
export const DEFAULT_HIGH_VALUE_APPROVER_ROLES = ["ADMIN"] as const;

export type RefundReasonCode =
  | "cancellation_before_dispatch"
  | "damaged"
  | "defective"
  | "wrong_item"
  | "missing_item"
  | "change_of_mind"
  | "size_exchange"
  | "late_payment"
  | "duplicate_payment"
  | "provider_failure"
  | "other";

export type RefundOutcome =
  | "eligible_for_review"
  | "needs_evidence"
  | "requires_human_approval"
  | "unsupported"
  | "ineligible";

export type RefundReason =
  | "authentication_required"
  | "order_not_owned"
  | "invalid_amount"
  | "unsupported_currency"
  | "no_payment_collected"
  | "payment_not_captured"
  | "payment_unverified"
  | "already_refunded"
  | "exceeds_remaining_refundable"
  | "exceeds_item_value"
  | "already_dispatched"
  | "not_delivered"
  | "outside_return_window"
  | "late_issue_report"
  | "non_returnable_category"
  | "category_eligibility_unverified"
  | "evidence_required"
  | "inspection_failed"
  | "inspection_required"
  | "exchange_workflow_not_supported"
  | "amount_above_threshold"
  | "cod_manual_settlement"
  | "provider_unavailable"
  | "reconciliation_required"
  | "approval_rejected"
  | "approval_required"
  | "change_of_mind_deductions_apply"
  | "eligible";

export type OrderStatusLike =
  | "PENDING"
  | "PAYMENT_PENDING"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUNDED"
  | "DEMO_PLACED";

export type PaymentRail = "stripe" | "razorpay" | "cod" | "none" | "unknown";
export type PaymentState = "captured" | "pending" | "failed" | "refunded" | "partial" | "none" | "unknown";
export type InspectionStatus = "not_required" | "pending" | "passed" | "failed";
export type ApprovalState = "not_required" | "pending" | "approved" | "rejected";

export interface RefundDecisionRules {
  /** Hypothetical amount boundary in integer paise; defaults to ₹1,000.00. */
  highValueThresholdMinor?: number;
  /** Roles allowed to approve above-threshold refunds (recommendation only). */
  highValueApproverRoles?: readonly string[];
  /** Parameterised policy windows, NOT enforced by the storefront backend yet. */
  returnWindowDays?: number;
  issueReportWindowHours?: number;
  /** Disable the hypothetical amount gate when the owner has not approved it. */
  applyHighValueApprovalRule?: boolean;
}

export interface RefundDecisionInput {
  actor: {
    authenticated: boolean;
    userId: string | null;
  };
  order: {
    id: string;
    ownerUserId: string | null;
    status: OrderStatusLike;
    paymentRail: PaymentRail;
    paymentStatus: PaymentState;
    currency: string;
    paidTotalMinor: number;
    previouslyRefundedMinor: number;
    deliveredAt?: string | null;
    dispatchedAt?: string | null;
    now: string;
  };
  request: {
    reason: RefundReasonCode;
    requestedAmountMinor: number;
    currency: string;
    /** Optional upper bound for the affected item(s), integer paise. */
    maxEligibleItemMinor?: number;
  };
  item: {
    category: string;
    /** Policy table value supplied by the caller; undefined = unknown (fail closed). */
    returnable?: boolean;
    evidenceProvided: boolean;
    inspectionStatus: InspectionStatus;
    approvalState?: ApprovalState;
  };
  providerStatus?: "ok" | "unavailable" | "unknown";
  rules?: RefundDecisionRules;
}

export interface RefundDecision {
  protocolVersion: string;
  outcome: RefundOutcome;
  reasonCodes: RefundReason[];
  explanation: string;
  conditions: string[];
  amounts: {
    currency: string;
    requestedMinor: number;
    paidTotalMinor: number;
    previouslyRefundedMinor: number;
    remainingBeforeMinor: number;
    remainingAfterIfApprovedMinor: number;
  };
  approval: {
    required: boolean;
    satisfied: boolean;
    thresholdMinor: number;
    approverRoles: string[];
    hypotheticalRule: boolean;
    note: string;
  };
  restock: {
    required: boolean;
    timing: "not_required" | "after_inspection";
    performed: false;
  };
  evaluatedAt: string;
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

const PAYMENT_ANOMALY_REASONS = new Set<RefundReasonCode>(["late_payment", "duplicate_payment", "provider_failure"]);

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isDelivered(status: OrderStatusLike): boolean {
  return status === "DELIVERED" || status === "REFUNDED";
}

function isDispatched(status: OrderStatusLike): boolean {
  return status === "SHIPPED" || status === "DELIVERED" || status === "REFUNDED";
}

function approvalSatisfied(approvalState: ApprovalState | undefined): boolean {
  return approvalState === "approved";
}

/**
 * Pure decision table. Precedence of outcomes:
 * ineligible > unsupported > needs_evidence > requires_human_approval > eligible_for_review.
 */
export function decideRefund(input: RefundDecisionInput): RefundDecision {
  const rules = input.rules ?? {};
  const thresholdMinor = rules.highValueThresholdMinor ?? HYPOTHETICAL_HIGH_VALUE_THRESHOLD_MINOR;
  const applyThresholdRule = rules.applyHighValueApprovalRule !== false;
  const approverRoles = [...(rules.highValueApproverRoles ?? DEFAULT_HIGH_VALUE_APPROVER_ROLES)];
  const returnWindowDays = rules.returnWindowDays ?? 7;
  const issueWindowHours = rules.issueReportWindowHours ?? 48;

  const reasons: RefundReason[] = [];
  const conditions: string[] = [];
  let hardBlock = false;
  let unsupported = false;
  let needsEvidence = false;
  let humanApproval = false;
  let restockRequired = false;
  let restockTiming: "not_required" | "after_inspection" = "not_required";

  const order = input.order;
  const request = input.request;
  const item = input.item;
  const nowMs = parseTimestamp(order.now) ?? Date.now();
  const deliveredMs = parseTimestamp(order.deliveredAt);

  const paidTotal = order.paidTotalMinor;
  const previouslyRefunded = order.previouslyRefundedMinor;
  const validAmounts =
    isNonNegativeInteger(paidTotal) &&
    isNonNegativeInteger(previouslyRefunded) &&
    isNonNegativeInteger(request.requestedAmountMinor);
  const validCurrency =
    request.currency.toUpperCase() === "INR" && order.currency.toUpperCase() === "INR";
  const currency = order.currency.toUpperCase();

  const remainingBefore = validAmounts ? Math.max(0, paidTotal - previouslyRefunded) : 0;
  const remainingAfter = validAmounts ? Math.max(0, remainingBefore - request.requestedAmountMinor) : 0;

  // 1. Authentication and ownership (fail closed before reading anything else).
  if (!input.actor.authenticated || !input.actor.userId) {
    reasons.push("authentication_required");
    hardBlock = true;
  } else if (!order.ownerUserId || order.ownerUserId !== input.actor.userId) {
    reasons.push("order_not_owned");
    hardBlock = true;
  }

  // 2. Input integrity.
  if (!validCurrency) {
    reasons.push("unsupported_currency");
    hardBlock = true;
  }
  if (!validAmounts || request.requestedAmountMinor <= 0) {
    reasons.push("invalid_amount");
    hardBlock = true;
  }
  if (previouslyRefunded > paidTotal) {
    reasons.push("invalid_amount");
    hardBlock = true;
  }

  // 3. Demo orders / no payment rail.
  const noMoneyCollected =
    order.status === "DEMO_PLACED" ||
    order.paymentRail === "none" ||
    order.paymentStatus === "none" ||
    (order.paymentRail === "cod" && order.paymentStatus !== "captured" && order.status !== "CANCELLED") ||
    paidTotal === 0;
  if (noMoneyCollected && !(order.paymentStatus === "captured" && paidTotal > 0)) {
    reasons.push("no_payment_collected");
    unsupported = true;
  }

  // 4. Payment-anomaly reasons are routed to reconciliation, never auto-approved.
  if (PAYMENT_ANOMALY_REASONS.has(request.reason)) {
    if (order.paymentStatus === "failed" || order.paymentStatus === "pending") {
      reasons.push("payment_not_captured");
      hardBlock = true;
    } else if (order.paymentStatus === "captured" || order.paymentStatus === "partial") {
      reasons.push("reconciliation_required");
      humanApproval = true;
      conditions.push("finance_reconciliation");
    } else {
      reasons.push("payment_unverified");
      hardBlock = true;
    }
  }

  // 5. Captured payment check (after no-payment check).
  if (order.paymentStatus === "refunded") {
    reasons.push("already_refunded");
    hardBlock = true;
  } else if (
    order.paymentStatus === "failed" ||
    order.paymentStatus === "pending" ||
    order.paymentStatus === "unknown"
  ) {
    if (!noMoneyCollected) {
      reasons.push(order.paymentStatus === "failed" ? "payment_not_captured" : "payment_unverified");
      hardBlock = true;
    }
  }

  // 6. Refundable amount overrun checks (never exceed what was paid).
  if (!hardBlock && !noMoneyCollected && validAmounts) {
    if (remainingBefore <= 0) {
      reasons.push("already_refunded");
      hardBlock = true;
    } else if (request.requestedAmountMinor > remainingBefore) {
      reasons.push("exceeds_remaining_refundable");
      hardBlock = true;
    } else if (
      request.maxEligibleItemMinor !== undefined &&
      isNonNegativeInteger(request.maxEligibleItemMinor) &&
      request.requestedAmountMinor > request.maxEligibleItemMinor
    ) {
      reasons.push("exceeds_item_value");
      hardBlock = true;
    }
  }

  // 7. Reason-specific rules.
  switch (request.reason) {
    case "cancellation_before_dispatch": {
      if (isDispatched(order.status)) {
        reasons.push("already_dispatched");
        hardBlock = true;
      } else if (order.paymentRail === "cod" && order.paymentStatus !== "captured") {
        reasons.push("no_payment_collected");
        unsupported = true;
      } else {
        conditions.push("cancellation_authorised_before_dispatch");
      }
      break;
    }
    case "damaged":
    case "defective":
    case "wrong_item":
    case "missing_item": {
      if (!isDelivered(order.status)) {
        // Unpaid/demo orders were already classified as unsupported above;
        // a paid order that is still in transit fails the delivered check.
        if (!noMoneyCollected) {
          reasons.push("not_delivered");
          hardBlock = true;
        }
        break;
      }
      if (deliveredMs === null) {
        reasons.push("payment_unverified");
        hardBlock = true;
        break;
      }
      const hoursSinceDelivery = (nowMs - deliveredMs) / MS_PER_HOUR;
      if (hoursSinceDelivery > issueWindowHours) {
        // Policy allows a documented late-claim exception review, not an auto refusal.
        reasons.push("late_issue_report");
        humanApproval = true;
      }
      if (!item.evidenceProvided) {
        reasons.push("evidence_required");
        needsEvidence = true;
      }
      if (item.inspectionStatus === "failed") {
        reasons.push("inspection_failed");
        hardBlock = true;
      } else if (item.inspectionStatus === "pending") {
        reasons.push("inspection_required");
        conditions.push("warehouse_inspection_required");
      }
      restockTiming = "after_inspection";
      restockRequired = item.inspectionStatus !== "failed";
      break;
    }
    case "change_of_mind": {
      if (!isDelivered(order.status)) {
        if (!noMoneyCollected) {
          reasons.push("not_delivered");
          hardBlock = true;
        }
        break;
      }
      if (deliveredMs === null) {
        reasons.push("payment_unverified");
        hardBlock = true;
        break;
      }
      const daysSinceDelivery = (nowMs - deliveredMs) / MS_PER_DAY;
      if (daysSinceDelivery > returnWindowDays) {
        reasons.push("outside_return_window");
        hardBlock = true;
        break;
      }
      if (item.returnable === undefined) {
        // Unknown category eligibility: fail closed to human review, never guess.
        reasons.push("category_eligibility_unverified");
        humanApproval = true;
        conditions.push("category_eligibility_unverified");
        break;
      }
      if (!item.returnable) {
        reasons.push("non_returnable_category");
        hardBlock = true;
        break;
      }
      if (item.inspectionStatus === "failed") {
        reasons.push("inspection_failed");
        hardBlock = true;
        break;
      }
      if (item.inspectionStatus !== "passed") {
        reasons.push("inspection_required");
        conditions.push("warehouse_inspection_required");
      }
      restockTiming = "after_inspection";
      restockRequired = true;
      reasons.push("change_of_mind_deductions_apply");
      conditions.push("deductions_per_approved_policy_snapshot");
      break;
    }
    case "size_exchange": {
      reasons.push("exchange_workflow_not_supported");
      unsupported = true;
      break;
    }
    case "provider_failure": {
      // Handled above as a payment anomaly.
      break;
    }
    case "other": {
      reasons.push("reconciliation_required");
      humanApproval = true;
      conditions.push("manual_review");
      break;
    }
    default:
      break;
  }

  // 8. COD settlement requires human-approved payout details (no online rail).
  if (!noMoneyCollected && order.paymentRail === "cod" && !hardBlock && !unsupported) {
    reasons.push("cod_manual_settlement");
    humanApproval = true;
    conditions.push("cod_payout_details_via_secure_support");
  }

  // 9. Provider outage fails closed to reconciliation, never replays blindly.
  if (input.providerStatus === "unavailable") {
    reasons.push("provider_unavailable");
    humanApproval = true;
    conditions.push("retry_only_after_idempotent_reconciliation");
  } else if (input.providerStatus === "unknown") {
    reasons.push("payment_unverified");
    hardBlock = true;
  }

  // 10. Hypothetical amount-based approval boundary (not active business policy).
  const overThreshold =
    applyThresholdRule && validAmounts && request.requestedAmountMinor > thresholdMinor;
  if (overThreshold) {
    reasons.push("amount_above_threshold");
    humanApproval = true;
    conditions.push("human_approval_above_hypothetical_threshold");
  }

  // 11. Prior approval state supplied by a trusted server-side workflow.
  const approvalWasSatisfied = approvalSatisfied(item.approvalState);
  if (item.approvalState === "rejected" && (humanApproval || overThreshold)) {
    reasons.push("approval_rejected");
    hardBlock = true;
  }

  // 12. Aggregate outcome by precedence.
  let outcome: RefundOutcome;
  if (hardBlock) {
    outcome = "ineligible";
  } else if (unsupported) {
    outcome = "unsupported";
  } else if (needsEvidence) {
    outcome = "needs_evidence";
  } else if (humanApproval && !approvalWasSatisfied) {
    outcome = "requires_human_approval";
    reasons.push("approval_required");
  } else {
    outcome = "eligible_for_review";
    reasons.push("eligible");
  }

  if (reasons.length === 0) reasons.push("eligible");
  // De-duplicate reason codes while preserving deterministic order.
  const uniqueReasons = [...new Set(reasons)];

  const approvalRequired =
    (outcome === "requires_human_approval" || (humanApproval && !approvalWasSatisfied)) &&
    !hardBlock &&
    !unsupported;

  return {
    protocolVersion: REFUND_DECISION_PROTOCOL_VERSION,
    outcome,
    reasonCodes: uniqueReasons,
    explanation: explainDecision(outcome, uniqueReasons),
    conditions: [...new Set(conditions)],
    amounts: {
      currency,
      requestedMinor: request.requestedAmountMinor,
      paidTotalMinor: paidTotal,
      previouslyRefundedMinor: previouslyRefunded,
      remainingBeforeMinor: remainingBefore,
      remainingAfterIfApprovedMinor: remainingAfter,
    },
    approval: {
      required: approvalRequired,
      satisfied: approvalRequired ? approvalWasSatisfied : true,
      thresholdMinor,
      approverRoles,
      hypotheticalRule: true,
      note:
        "The high-value threshold is a hypothetical protocol parameter pending owner approval; it is not active shop policy or an executed refund rule.",
    },
    restock: {
      required: restockRequired && !hardBlock && !unsupported,
      timing: restockTiming,
      performed: false,
    },
    evaluatedAt: order.now,
  };
}

const EXPLANATIONS: Record<RefundOutcome, string> = {
  eligible_for_review:
    "The request passes the deterministic pre-checks and may proceed to the authorised review workflow. This is not a completed refund.",
  needs_evidence:
    "More evidence (for example photos of the item, packaging and shipping label) is required before the request can be reviewed.",
  requires_human_approval:
    "A trained human approver must review this request before any refund can be initiated.",
  unsupported:
    "This workflow is not supported by the current ShopGrade system; no refund or exchange has been initiated.",
  ineligible:
    "The request does not meet the deterministic refund pre-conditions for the stated reason.",
};

export function explainDecision(outcome: RefundOutcome, reasonCodes: readonly RefundReason[]): string {
  const base = EXPLANATIONS[outcome];
  const detail = reasonCodes.filter((code) => code !== "eligible").join(", ");
  return detail ? `${base} Reasons: ${detail}.` : base;
}

export interface RefundAmountInput {
  currency: string;
  itemPaidMinor: number;
  taxPaidMinor: number;
  /** Shipping actually paid on the order, integer paise. */
  shippingPaidMinor: number;
  /** Discount already reflected in itemPaidMinor (informational). */
  discountAllocatedMinor?: number;
  /** Deductions supplied from the approved policy snapshot (0 when none apply). */
  pickupFeeMinor?: number;
  deliveryFeeDeductionMinor?: number;
  promoClawbackMinor?: number;
  /** True when the whole order is being returned/refunded (shipping refundable). */
  fullOrderReturn?: boolean;
  /** True for our-error cases where shipping is refunded even on partial return. */
  shippingRefundable?: boolean;
  previouslyRefundedMinor?: number;
  paidTotalMinor: number;
}

export interface RefundAmountBreakdown {
  currency: string;
  itemPaidMinor: number;
  taxPaidMinor: number;
  shippingRefundMinor: number;
  deductionsMinor: number;
  computedRefundMinor: number;
  cappedRefundMinor: number;
  remainingBeforeMinor: number;
  capped: boolean;
  note: string;
}

/**
 * Transparent refund arithmetic. It never exceeds what was paid and never
 * invents deduction rates: all fees are supplied by the caller from an
 * approved policy snapshot. Returned values are for review/explanation only.
 */
export function computeRefundBreakdown(input: RefundAmountInput): RefundAmountBreakdown {
  const nonNegative = (value: number | undefined) =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const itemPaid = nonNegative(input.itemPaidMinor);
  const taxPaid = nonNegative(input.taxPaidMinor);
  const shippingPaid = nonNegative(input.shippingPaidMinor);
  const pickup = nonNegative(input.pickupFeeMinor);
  const deliveryDeduction = nonNegative(input.deliveryFeeDeductionMinor);
  const promoClawback = nonNegative(input.promoClawbackMinor);
  const previouslyRefunded = nonNegative(input.previouslyRefundedMinor);
  const paidTotal = nonNegative(input.paidTotalMinor);
  const remainingBefore = Math.max(0, paidTotal - previouslyRefunded);

  const shippingRefund = input.shippingRefundable || input.fullOrderReturn ? shippingPaid : 0;
  const deductions = pickup + deliveryDeduction + promoClawback;
  const computedRefund = Math.max(0, itemPaid + taxPaid + shippingRefund - deductions);
  const cappedRefund = Math.min(computedRefund, remainingBefore);
  return {
    currency: input.currency.toUpperCase(),
    itemPaidMinor: itemPaid,
    taxPaidMinor: taxPaid,
    shippingRefundMinor: shippingRefund,
    deductionsMinor: deductions,
    computedRefundMinor: computedRefund,
    cappedRefundMinor: cappedRefund,
    remainingBeforeMinor: remainingBefore,
    capped: cappedRefund !== computedRefund,
    note:
      "Computed from caller-supplied order snapshot components. Fees/deductions are not active policy until approved by the owner and enforced by a server-side refund service. No refund was initiated.",
  };
}
