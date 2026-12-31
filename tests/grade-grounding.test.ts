import { describe, expect, it } from "vitest";
import {
  findUngroundedClaims,
  validateGroundedClaims,
} from "@/lib/ai/grade/grounding";
import { validateGroundedReply } from "@/lib/ai/llm";

const FACTS = [
  "POLICY: Refund timelines — Refunds are initiated within 1–2 business days and reach you in 5–7 business days.",
  "GST is charged at 18% on taxable value.",
  "Sale ends 2026-12-31. Read /policies/refund#refund-timelines for details.",
  "Contact support@shopgrade.example. Delivery fee is ₹79 below ₹999.",
].join("\n");

describe("grounded claim validation", () => {
  it("accepts a reply whose amounts, percentages, durations, dates, URLs and emails are all in the facts", () => {
    const reply =
      "Refunds reach you in 5–7 business days after initiation (1–2 business days), GST is 18%, the sale ends 2026-12-31, the fee is ₹79 below ₹999, see /policies/refund#refund-timelines or email support@shopgrade.example.";
    expect(findUngroundedClaims(reply, FACTS)).toEqual([]);
    expect(validateGroundedClaims(reply, FACTS)).toEqual({ ok: true, violations: [] });
    expect(validateGroundedReply(reply, FACTS)).toBe(reply);
  });

  it("flags invented percentages, durations, dates, URLs and emails", () => {
    const reply =
      "Get 25% off, refunds in 30 days, offer valid 2027-01-15, see https://evil.example/claim or mail help@evil.example.";
    const violations = findUngroundedClaims(reply, FACTS);
    expect(violations).toEqual(
      expect.arrayContaining([
        { kind: "percent", value: "25" },
        { kind: "duration", value: "30 days" },
        { kind: "date", value: "2027-01-15" },
        { kind: "url", value: "https://evil.example/claim" },
        { kind: "email", value: "help@evil.example" },
      ]),
    );
    expect(validateGroundedReply(reply, FACTS)).toBeNull();
  });

  it("enforces each claim kind independently in LLM rewrites", () => {
    const cases = [
      "Refunds reach you in 10 business days.",
      "GST is charged at 5% on taxable value.",
      "The sale ends 2027-01-01.",
      "See /policies/refund#made-up-section for details.",
      "Email refunds@shopgrade.example for help.",
      "The fee is ₹49 below ₹999.",
    ];
    for (const reply of cases) {
      expect(validateGroundedReply(reply, FACTS)).toBeNull();
    }
    expect(validateGroundedReply("Refunds reach you in 5–7 business days; see /policies/refund#refund-timelines.", FACTS)).not.toBeNull();
  });

  it("treats currency amount variants with commas and trailing zeros as equal", () => {
    const facts = "Order total is ₹1,299.00 and delivery is ₹79.";
    expect(findUngroundedClaims("Pay ₹1299 and ₹79.0 delivery.", facts)).toEqual([]);
    expect(findUngroundedClaims("Pay ₹1,300 delivery.", facts)).toEqual([
      { kind: "currency", value: "1300" },
    ]);
  });

  it("matches durations regardless of qualifier, range dash and pluralization", () => {
    const facts = "Dispatch within 1-2 business days and delivery in 4–7 days.";
    expect(findUngroundedClaims("Dispatch in 1–2 business days, delivery in 4-7 days.", facts)).toEqual([]);
    expect(findUngroundedClaims("Delivery in 4–7 hours.", facts)).toEqual([
      { kind: "duration", value: "4-7 hours" },
    ]);
  });

  it("matches text dates against ISO dates in the facts and vice versa", () => {
    const facts = "Offer valid until 2026-12-31.";
    expect(findUngroundedClaims("Offer valid until 31 December 2026.", facts)).toEqual([]);
    expect(findUngroundedClaims("Offer valid until 1 January 2027.", facts)).toEqual([
      { kind: "date", value: "1 January 2027" },
    ]);
  });

  it("requires full https URLs to appear verbatim in the facts", () => {
    const facts = "Read https://shopgrade.example/policies/refund before ordering.";
    expect(findUngroundedClaims("See https://shopgrade.example/policies/refund.", facts)).toEqual([]);
    expect(findUngroundedClaims("See https://shopgrade.example/policies/refund/extra.", facts)).toEqual([
      { kind: "url", value: "https://shopgrade.example/policies/refund/extra" },
    ]);
  });

  it("still rejects order numbers that do not appear in the facts", () => {
    const facts = "Order SG-AB12-CD34 is DELIVERED.";
    expect(validateGroundedReply("Order SG-AB12-CD34 is DELIVERED and should arrive in 2 days.", facts)).toBeNull();
    expect(validateGroundedReply("Order SG-AB12-CD34 is DELIVERED.", facts)).toBe("Order SG-AB12-CD34 is DELIVERED.");
  });
});
