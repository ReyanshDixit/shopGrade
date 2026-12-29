import { describe, expect, it } from "vitest";
import {
  calculateTotals,
  decimalToMinor,
  formatMinor,
  fromMinorUnits,
  FREE_SHIPPING_THRESHOLD_MINOR,
  SHIPPING_FLAT_MINOR,
  TAX_RATE_BPS,
  toMinorUnits,
} from "@/lib/money";

describe("money helpers", () => {
  it("converts decimal strings to minor units without float drift", () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits("1299.00")).toBe(129900);
    expect(decimalToMinor({ toString: () => "49.50" })).toBe(4950);
    expect(fromMinorUnits(1999)).toBe(19.99);
  });

  it("formats INR amounts in en-IN locale", () => {
    const formatted = formatMinor(129900, "INR");
    expect(formatted).toContain("1,299");
    expect(formatMinor(0, "INR")).toContain("0");
  });

  it("rejects non-numeric amounts", () => {
    expect(() => toMinorUnits(Number.NaN)).toThrow("Invalid monetary amount");
  });

  it("characterises the pricing contract", () => {
    expect(FREE_SHIPPING_THRESHOLD_MINOR).toBe(99900);
    expect(SHIPPING_FLAT_MINOR).toBe(7900);
    expect(TAX_RATE_BPS).toBe(1800);
  });
});

describe("calculateTotals", () => {
  it("returns zero totals for an empty cart", () => {
    expect(calculateTotals([])).toEqual({
      subtotalMinor: 0,
      discountMinor: 0,
      shippingMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
    });
  });

  it("adds flat shipping and 18% GST below the free-shipping threshold", () => {
    const totals = calculateTotals([{ unitPriceMinor: 50000, quantity: 1 }]);
    expect(totals.subtotalMinor).toBe(50000);
    expect(totals.shippingMinor).toBe(7900);
    expect(totals.taxMinor).toBe(9000);
    expect(totals.totalMinor).toBe(66900);
  });

  it("waives shipping exactly at the threshold", () => {
    const totals = calculateTotals([{ unitPriceMinor: 99900, quantity: 1 }]);
    expect(totals.shippingMinor).toBe(0);
    expect(totals.taxMinor).toBe(17982);
    expect(totals.totalMinor).toBe(117882);
  });

  it("waives shipping above the threshold and sums multiple lines", () => {
    const totals = calculateTotals([
      { unitPriceMinor: 80000, quantity: 2 },
      { unitPriceMinor: 9999, quantity: 1 },
    ]);
    expect(totals.subtotalMinor).toBe(169999);
    expect(totals.shippingMinor).toBe(0);
    expect(totals.taxMinor).toBe(Math.round((169999 * 1800) / 10000));
  });

  it("applies discounts before shipping and tax and clamps them to subtotal", () => {
    const discounted = calculateTotals([{ unitPriceMinor: 100000, quantity: 1 }], {
      discountMinor: 50000,
    });
    expect(discounted.discountMinor).toBe(50000);
    expect(discounted.shippingMinor).toBe(7900);
    expect(discounted.taxMinor).toBe(9000);
    expect(discounted.totalMinor).toBe(66900);

    const clamped = calculateTotals([{ unitPriceMinor: 10000, quantity: 1 }], {
      discountMinor: 999999,
    });
    expect(clamped.discountMinor).toBe(10000);
    expect(clamped.totalMinor).toBe(0);
    expect(clamped.shippingMinor).toBe(0);
  });

  it("never mixes up line totals for fractional quantities", () => {
    const totals = calculateTotals([{ unitPriceMinor: 19999, quantity: 3 }]);
    expect(totals.subtotalMinor).toBe(59997);
    expect(totals.shippingMinor).toBe(7900);
    expect(totals.taxMinor).toBe(10799);
    expect(totals.totalMinor).toBe(78696);
  });
});
