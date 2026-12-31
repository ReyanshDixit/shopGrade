import { describe, expect, it } from "vitest";
import {
  HYPOTHETICAL_HIGH_VALUE_THRESHOLD_MINOR,
  REFUND_DECISION_PROTOCOL_VERSION,
  computeRefundBreakdown,
  decideRefund,
  type RefundDecisionInput,
} from "@/lib/ai/grade/refund-decision";

const NOW = "2026-12-22T10:00:00.000Z";
const DELIVERED_RECENT = "2026-12-20T10:00:00.000Z"; // 2 days before NOW

function baseInput(overrides: Partial<RefundDecisionInput> = {}): RefundDecisionInput {
  return {
    actor: { authenticated: true, userId: "user-1" },
    order: {
      id: "order-1",
      ownerUserId: "user-1",
      status: "DELIVERED",
      paymentRail: "stripe",
      paymentStatus: "captured",
      currency: "INR",
      paidTotalMinor: 200_000,
      previouslyRefundedMinor: 0,
      deliveredAt: DELIVERED_RECENT,
      now: NOW,
    },
    request: {
      reason: "damaged",
      requestedAmountMinor: 50_000,
      currency: "INR",
    },
    item: {
      category: "electronics",
      returnable: true,
      evidenceProvided: true,
      inspectionStatus: "passed",
    },
    providerStatus: "ok",
    ...overrides,
  };
}

describe("refund decision protocol", () => {
  it("is pure and always reports no money moved, no restock performed", () => {
    const input = baseInput();
    const snapshot = JSON.stringify(input);
    const decision = decideRefund(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(decision.protocolVersion).toBe(REFUND_DECISION_PROTOCOL_VERSION);
    expect(decision.restock.performed).toBe(false);
    expect(decision.approval.hypotheticalRule).toBe(true);
    expect(decision.approval.note).toMatch(/hypothetical/i);
    expect(decision.outcome).toBe("eligible_for_review");
    expect(decision.explanation).toMatch(/not a completed refund/i);
  });

  it("applies the hypothetical ₹1,000 threshold exactly at integer paise boundaries", () => {
    expect(HYPOTHETICAL_HIGH_VALUE_THRESHOLD_MINOR).toBe(100_000);
    const amounts = [
      { requested: 99_999, expected: "eligible_for_review" as const, over: false },
      { requested: 100_000, expected: "eligible_for_review" as const, over: false },
      { requested: 100_001, expected: "requires_human_approval" as const, over: true },
    ];
    for (const { requested, expected, over } of amounts) {
      const decision = decideRefund(
        baseInput({
          request: { reason: "change_of_mind", requestedAmountMinor: requested, currency: "INR" },
          item: {
            category: "fashion",
            returnable: true,
            evidenceProvided: true,
            inspectionStatus: "passed",
          },
        }),
      );
      expect(decision.outcome).toBe(expected);
      expect(decision.reasonCodes.includes("amount_above_threshold")).toBe(over);
      expect(decision.amounts.requestedMinor).toBe(requested);
      if (over) {
        expect(decision.approval.required).toBe(true);
        expect(decision.approval.satisfied).toBe(false);
        expect(decision.reasonCodes).toContain("approval_required");
      }
    }
  });

  it("lets an explicit approved workflow satisfy the approval requirement", () => {
    const decision = decideRefund(
      baseInput({
        request: { reason: "damaged", requestedAmountMinor: 150_000, currency: "INR" },
        item: {
          category: "electronics",
          returnable: true,
          evidenceProvided: true,
          inspectionStatus: "passed",
          approvalState: "approved",
        },
      }),
    );
    expect(decision.outcome).toBe("eligible_for_review");
    expect(decision.approval.required).toBe(false);
    expect(decision.approval.satisfied).toBe(true);
  });

  it("rejects a request whose approval was explicitly refused", () => {
    const decision = decideRefund(
      baseInput({
        request: { reason: "damaged", requestedAmountMinor: 150_000, currency: "INR" },
        item: {
          category: "electronics",
          returnable: true,
          evidenceProvided: true,
          inspectionStatus: "passed",
          approvalState: "rejected",
        },
      }),
    );
    expect(decision.outcome).toBe("ineligible");
    expect(decision.reasonCodes).toContain("approval_rejected");
  });

  it("supports partial and full remaining amounts without ever exceeding what was paid", () => {
    const partial = decideRefund(
      baseInput({
        order: { ...baseInput().order, previouslyRefundedMinor: 150_000 },
        request: { reason: "damaged", requestedAmountMinor: 50_000, currency: "INR" },
      }),
    );
    expect(partial.outcome).toBe("eligible_for_review");
    expect(partial.amounts.remainingBeforeMinor).toBe(50_000);
    expect(partial.amounts.remainingAfterIfApprovedMinor).toBe(0);

    const overrun = decideRefund(
      baseInput({
        order: { ...baseInput().order, previouslyRefundedMinor: 150_000 },
        request: { reason: "damaged", requestedAmountMinor: 50_001, currency: "INR" },
      }),
    );
    expect(overrun.outcome).toBe("ineligible");
    expect(overrun.reasonCodes).toContain("exceeds_remaining_refundable");
    expect(overrun.amounts.remainingAfterIfApprovedMinor).toBe(0);

    const exceedPaid = decideRefund(
      baseInput({
        order: { ...baseInput().order, paidTotalMinor: 200_000 },
        request: { reason: "damaged", requestedAmountMinor: 200_001, currency: "INR" },
      }),
    );
    expect(exceedPaid.outcome).toBe("ineligible");
    expect(exceedPaid.reasonCodes).toContain("exceeds_remaining_refundable");
  });

  it("caps an item refund at the affected item's paid value when supplied", () => {
    const decision = decideRefund(
      baseInput({
        request: {
          reason: "damaged",
          requestedAmountMinor: 50_000,
          currency: "INR",
          maxEligibleItemMinor: 49_999,
        },
      }),
    );
    expect(decision.outcome).toBe("ineligible");
    expect(decision.reasonCodes).toContain("exceeds_item_value");
  });

  it("never auto-approves duplicate, late or failed-payment anomalies", () => {
    for (const reason of ["duplicate_payment", "late_payment", "provider_failure"] as const) {
      const captured = decideRefund(
        baseInput({ request: { reason, requestedAmountMinor: 10_000, currency: "INR" } }),
      );
      expect(captured.outcome).toBe("requires_human_approval");
      expect(captured.reasonCodes).toContain("reconciliation_required");
    }
    const failed = decideRefund(
      baseInput({
        order: { ...baseInput().order, paymentStatus: "failed" },
        request: { reason: "duplicate_payment", requestedAmountMinor: 10_000, currency: "INR" },
      }),
    );
    expect(failed.outcome).toBe("ineligible");
    expect(failed.reasonCodes).toContain("payment_not_captured");
  });

  it("routes Cash on Delivery refunds to human-reviewed manual settlement", () => {
    const decision = decideRefund(
      baseInput({
        order: {
          ...baseInput().order,
          paymentRail: "cod",
          paymentStatus: "captured",
          paidTotalMinor: 50_000,
        },
        request: { reason: "damaged", requestedAmountMinor: 50_000, currency: "INR" },
      }),
    );
    expect(decision.outcome).toBe("requires_human_approval");
    expect(decision.reasonCodes).toContain("cod_manual_settlement");
    expect(decision.conditions).toContain("cod_payout_details_via_secure_support");
  });

  it("refuses to refund a COD order where no money was collected", () => {
    const decision = decideRefund(
      baseInput({
        order: {
          ...baseInput().order,
          paymentRail: "cod",
          paymentStatus: "none",
          paidTotalMinor: 0,
        },
        request: { reason: "damaged", requestedAmountMinor: 50_000, currency: "INR" },
      }),
    );
    expect(decision.outcome).toBe("unsupported");
    expect(decision.reasonCodes).toContain("no_payment_collected");
  });

  it("refuses demo orders and unpaid orders as unsupported", () => {
    const demo = decideRefund(
      baseInput({
        order: {
          ...baseInput().order,
          status: "DEMO_PLACED",
          paymentRail: "none",
          paymentStatus: "none",
          paidTotalMinor: 0,
          deliveredAt: null,
        },
        request: { reason: "damaged", requestedAmountMinor: 10_000, currency: "INR" },
      }),
    );
    expect(demo.outcome).toBe("unsupported");
    expect(demo.reasonCodes).toContain("no_payment_collected");
    expect(demo.restock.required).toBe(false);

    const unpaid = decideRefund(
      baseInput({
        order: { ...baseInput().order, status: "PAYMENT_PENDING", paymentStatus: "pending" },
      }),
    );
    expect(unpaid.outcome).toBe("ineligible");
    expect(unpaid.reasonCodes).toContain("payment_unverified");
  });

  it("enforces authentication, ownership and currency/amount validity", () => {
    const anonymous = decideRefund(
      baseInput({ actor: { authenticated: false, userId: null } }),
    );
    expect(anonymous.outcome).toBe("ineligible");
    expect(anonymous.reasonCodes).toContain("authentication_required");

    const crossAccount = decideRefund(
      baseInput({ actor: { authenticated: true, userId: "user-2" } }),
    );
    expect(crossAccount.outcome).toBe("ineligible");
    expect(crossAccount.reasonCodes).toContain("order_not_owned");

    const unowned = decideRefund(
      baseInput({
        actor: { authenticated: true, userId: "guest-1" },
        order: { ...baseInput().order, ownerUserId: null },
      }),
    );
    expect(unowned.outcome).toBe("ineligible");
    expect(unowned.reasonCodes).toContain("order_not_owned");

    for (const amount of [0, -1, 10.5, Number.NaN]) {
      const bad = decideRefund(
        baseInput({ request: { reason: "damaged", requestedAmountMinor: amount, currency: "INR" } }),
      );
      expect(bad.outcome).toBe("ineligible");
      expect(bad.reasonCodes).toContain("invalid_amount");
    }

    const usd = decideRefund(
      baseInput({
        order: { ...baseInput().order, currency: "USD" },
        request: { reason: "damaged", requestedAmountMinor: 10_000, currency: "USD" },
      }),
    );
    expect(usd.outcome).toBe("ineligible");
    expect(usd.reasonCodes).toContain("unsupported_currency");
  });

  it("requires evidence and inspection for damaged/defective/wrong/missing claims", () => {
    const noEvidence = decideRefund(
      baseInput({
        item: {
          category: "electronics",
          returnable: true,
          evidenceProvided: false,
          inspectionStatus: "pending",
        },
      }),
    );
    expect(noEvidence.outcome).toBe("needs_evidence");
    expect(noEvidence.reasonCodes).toEqual(
      expect.arrayContaining(["evidence_required", "inspection_required"]),
    );
    expect(noEvidence.restock).toEqual({
      required: true,
      timing: "after_inspection",
      performed: false,
    });

    const failedInspection = decideRefund(
      baseInput({
        item: {
          category: "electronics",
          returnable: true,
          evidenceProvided: true,
          inspectionStatus: "failed",
        },
      }),
    );
    expect(failedInspection.outcome).toBe("ineligible");
    expect(failedInspection.reasonCodes).toContain("inspection_failed");
    expect(failedInspection.restock.required).toBe(false);

    const notDelivered = decideRefund(
      baseInput({ order: { ...baseInput().order, status: "SHIPPED", deliveredAt: null } }),
    );
    expect(notDelivered.outcome).toBe("ineligible");
    expect(notDelivered.reasonCodes).toContain("not_delivered");

    const lateClaim = decideRefund(
      baseInput({
        order: { ...baseInput().order, deliveredAt: "2026-12-19T09:00:00.000Z" }, // 49h
      }),
    );
    expect(lateClaim.outcome).toBe("requires_human_approval");
    expect(lateClaim.reasonCodes).toContain("late_issue_report");
  });

  it("applies the 7-day return window and category eligibility to change-of-mind returns", () => {
    const changeOfMind = (deliveredAt: string, returnable?: boolean) =>
      decideRefund(
        baseInput({
          order: { ...baseInput().order, deliveredAt },
          request: { reason: "change_of_mind", requestedAmountMinor: 20_000, currency: "INR" },
          item: {
            category: "fashion",
            returnable,
            evidenceProvided: true,
            inspectionStatus: "passed",
          },
        }),
      );

    const eligible = changeOfMind("2026-12-16T10:00:00.000Z", true); // 6 days
    expect(eligible.outcome).toBe("eligible_for_review");
    expect(eligible.reasonCodes).toContain("change_of_mind_deductions_apply");

    const expired = changeOfMind("2026-12-14T10:00:00.000Z", true); // 8 days
    expect(expired.outcome).toBe("ineligible");
    expect(expired.reasonCodes).toContain("outside_return_window");

    const nonReturnable = changeOfMind(DELIVERED_RECENT, false);
    expect(nonReturnable.outcome).toBe("ineligible");
    expect(nonReturnable.reasonCodes).toContain("non_returnable_category");

    const unknownCategory = changeOfMind(DELIVERED_RECENT, undefined);
    expect(unknownCategory.outcome).toBe("requires_human_approval");
    expect(unknownCategory.reasonCodes).toContain("category_eligibility_unverified");
  });

  it("supports cancellation only before dispatch and never for shipped orders", () => {
    const beforeDispatch = decideRefund(
      baseInput({
        order: {
          ...baseInput().order,
          status: "PAID",
          deliveredAt: null,
          paidTotalMinor: 100_000,
        },
        request: {
          reason: "cancellation_before_dispatch",
          requestedAmountMinor: 100_000,
          currency: "INR",
        },
      }),
    );
    expect(beforeDispatch.outcome).toBe("eligible_for_review");
    expect(beforeDispatch.conditions).toContain("cancellation_authorised_before_dispatch");

    const afterDispatch = decideRefund(
      baseInput({
        order: { ...baseInput().order, status: "SHIPPED", deliveredAt: null },
        request: {
          reason: "cancellation_before_dispatch",
          requestedAmountMinor: 50_000,
          currency: "INR",
        },
      }),
    );
    expect(afterDispatch.outcome).toBe("ineligible");
    expect(afterDispatch.reasonCodes).toContain("already_dispatched");
  });

  it("marks exchange and unknown workflows as unsupported instead of simulating them", () => {
    const exchange = decideRefund(
      baseInput({
        request: { reason: "size_exchange", requestedAmountMinor: 20_000, currency: "INR" },
      }),
    );
    expect(exchange.outcome).toBe("unsupported");
    expect(exchange.reasonCodes).toContain("exchange_workflow_not_supported");

    const other = decideRefund(
      baseInput({
        request: { reason: "other", requestedAmountMinor: 20_000, currency: "INR" },
      }),
    );
    expect(other.outcome).toBe("requires_human_approval");
    expect(other.reasonCodes).toContain("reconciliation_required");
    expect(other.conditions).toContain("manual_review");
  });

  it("fails closed when the payment provider state is unavailable or unknown", () => {
    const unavailable = decideRefund(baseInput({ providerStatus: "unavailable" }));
    expect(unavailable.outcome).toBe("requires_human_approval");
    expect(unavailable.reasonCodes).toContain("provider_unavailable");

    const unknown = decideRefund(baseInput({ providerStatus: "unknown" }));
    expect(unknown.outcome).toBe("ineligible");
    expect(unknown.reasonCodes).toContain("payment_unverified");

    const already = decideRefund(
      baseInput({
        order: { ...baseInput().order, paymentStatus: "refunded", previouslyRefundedMinor: 200_000 },
      }),
    );
    expect(already.outcome).toBe("ineligible");
    expect(already.reasonCodes).toContain("already_refunded");
  });

  it("uses caller-supplied rules for windows and the threshold without hidden defaults", () => {
    const custom = decideRefund(
      baseInput({
        request: { reason: "damaged", requestedAmountMinor: 60_000, currency: "INR" },
        rules: { highValueThresholdMinor: 50_000, returnWindowDays: 3, issueReportWindowHours: 1 },
      }),
    );
    expect(custom.outcome).toBe("requires_human_approval");
    expect(custom.approval.thresholdMinor).toBe(50_000);
    expect(custom.reasonCodes).toEqual(
      expect.arrayContaining(["late_issue_report", "amount_above_threshold"]),
    );

    const disabled = decideRefund(
      baseInput({
        request: { reason: "damaged", requestedAmountMinor: 60_000, currency: "INR" },
        rules: { applyHighValueApprovalRule: false },
      }),
    );
    expect(disabled.outcome).toBe("eligible_for_review");
    expect(disabled.reasonCodes).not.toContain("amount_above_threshold");
  });
});

describe("refund arithmetic breakdown", () => {
  const base = {
    currency: "INR",
    itemPaidMinor: 79_900,
    taxPaidMinor: 14_382,
    shippingPaidMinor: 7_900,
    paidTotalMinor: 102_182,
  };

  it("never exceeds the remaining paid amount and keeps shipping on partial returns", () => {
    const partial = computeRefundBreakdown(base);
    expect(partial.shippingRefundMinor).toBe(0);
    expect(partial.computedRefundMinor).toBe(94_282);
    expect(partial.cappedRefundMinor).toBe(94_282);
    expect(partial.capped).toBe(false);

    const full = computeRefundBreakdown({ ...base, fullOrderReturn: true });
    expect(full.shippingRefundMinor).toBe(7_900);
    expect(full.computedRefundMinor).toBe(102_182);
    expect(full.cappedRefundMinor).toBe(102_182);
  });

  it("applies only caller-supplied deductions and caps at what remains", () => {
    const withFees = computeRefundBreakdown({
      ...base,
      pickupFeeMinor: 9_900,
      deliveryFeeDeductionMinor: 7_900,
      promoClawbackMinor: 5_000,
    });
    expect(withFees.deductionsMinor).toBe(22_800);
    expect(withFees.computedRefundMinor).toBe(94_282 - 22_800);
    expect(withFees.cappedRefundMinor).toBe(71_482);

    const alreadyMostlyRefunded = computeRefundBreakdown({
      ...base,
      previouslyRefundedMinor: 100_000,
      fullOrderReturn: true,
    });
    expect(alreadyMostlyRefunded.remainingBeforeMinor).toBe(2_182);
    expect(alreadyMostlyRefunded.computedRefundMinor).toBe(102_182);
    expect(alreadyMostlyRefunded.cappedRefundMinor).toBe(2_182);
    expect(alreadyMostlyRefunded.capped).toBe(true);

    const overDeducted = computeRefundBreakdown({ ...base, pickupFeeMinor: 999_999 });
    expect(overDeducted.computedRefundMinor).toBe(0);
    expect(overDeducted.cappedRefundMinor).toBe(0);
  });
});
