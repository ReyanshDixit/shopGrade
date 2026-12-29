import { describe, expect, it } from "vitest";
import {
  canTransitionFulfillment,
  isPaidLikeStatus,
  isUnpaidStatus,
  PAID_LIKE_STATUSES,
  statusLabel,
  UNPAID_STATUSES,
} from "@/lib/domain/orders";

describe("order status domain rules", () => {
  it("allows only the forward fulfilment chain", () => {
    expect(canTransitionFulfillment("PAID", "PROCESSING")).toBe(true);
    expect(canTransitionFulfillment("PROCESSING", "SHIPPED")).toBe(true);
    expect(canTransitionFulfillment("SHIPPED", "DELIVERED")).toBe(true);
  });

  it("rejects skipped, backwards and unknown transitions", () => {
    expect(canTransitionFulfillment("PAID", "SHIPPED")).toBe(false);
    expect(canTransitionFulfillment("PAID", "DELIVERED")).toBe(false);
    expect(canTransitionFulfillment("PROCESSING", "PAID")).toBe(false);
    expect(canTransitionFulfillment("DELIVERED", "PROCESSING")).toBe(false);
    expect(canTransitionFulfillment("PAYMENT_PENDING", "PROCESSING")).toBe(false);
    expect(canTransitionFulfillment("CANCELLED", "PROCESSING")).toBe(false);
    expect(canTransitionFulfillment("SOMETHING_ELSE", "PROCESSING")).toBe(false);
  });

  it("treats payment-captured states as paid-like and pending states as unpaid", () => {
    for (const status of PAID_LIKE_STATUSES) {
      expect(isPaidLikeStatus(status)).toBe(true);
      expect(isUnpaidStatus(status)).toBe(false);
    }
    for (const status of UNPAID_STATUSES) {
      expect(isUnpaidStatus(status)).toBe(true);
      expect(isPaidLikeStatus(status)).toBe(false);
    }
    expect(isPaidLikeStatus("CANCELLED")).toBe(false);
    expect(isUnpaidStatus("CANCELLED")).toBe(false);
  });

  it("exposes human labels with a safe fallback", () => {
    expect(statusLabel("PAYMENT_PENDING")).toBe("Awaiting payment");
    expect(statusLabel("SHIPPED")).toBe("Shipped");
    expect(statusLabel("CUSTOM_STATE")).toBe("CUSTOM_STATE");
  });
});
