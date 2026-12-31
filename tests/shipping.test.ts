import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHIPPING_RULES,
  zoneForDestination,
} from "@/lib/services/shipping-service";

describe("deterministic shipping zones", () => {
  it("classifies metro pincodes", () => {
    expect(zoneForDestination("560001")).toBe("metro");
    expect(zoneForDestination("Bengaluru 560001")).toBe("metro");
    expect(zoneForDestination("110001")).toBe("metro");
    expect(zoneForDestination({ city: "Mumbai", postalCode: "400001" })).toBe("metro");
  });

  it("classifies rest-of-India destinations", () => {
    expect(zoneForDestination("302001")).toBe("rest");
    expect(zoneForDestination("Jaipur")).toBe("rest");
    expect(zoneForDestination("Mumbai")).toBe("rest");
    expect(zoneForDestination({ city: "Pune", state: "Maharashtra", postalCode: "411001" })).toBe("metro");
  });

  it("classifies remote states and pincode prefixes", () => {
    expect(zoneForDestination("781001")).toBe("remote");
    expect(zoneForDestination("Guwahati, Assam")).toBe("remote");
    expect(zoneForDestination({ city: "Srinagar", state: "Jammu and Kashmir", postalCode: "190001" })).toBe("remote");
    expect(zoneForDestination("190001")).toBe("remote");
  });

  it("keeps the rules table defaults deterministic (minor units, ETA ranges)", () => {
    expect(DEFAULT_SHIPPING_RULES.map((rule) => rule.zone)).toEqual(["metro", "rest", "remote"]);
    for (const rule of DEFAULT_SHIPPING_RULES) {
      expect(rule.minDays).toBeGreaterThan(0);
      expect(rule.maxDays).toBeGreaterThanOrEqual(rule.minDays);
      expect(Number.isInteger(rule.baseRateMinor)).toBe(true);
      expect(Number.isInteger(rule.perItemMinor)).toBe(true);
    }
    const metro = DEFAULT_SHIPPING_RULES[0]!;
    expect(metro.baseRateMinor).toBe(4900);
    expect(metro.freeShippingThresholdMinor).toBe(99900);
  });
});
