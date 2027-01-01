import { describe, expect, it } from "vitest";
import { parseAssistantQuery } from "@/lib/ai/query-parser";
import { containsSensitiveCredentials, redactCatalogPersonalData, isSingleCatalogSearchCall, parseConfirmedDemoOrder, publicCatalogPlan, storedDemoEta } from "@/lib/ai/grade/protocol";

describe("Grade bounded protocol", () => {
  it("only admits an exact explicit demo confirmation and valid quantity", () => {
    expect(parseConfirmedDemoOrder("confirm demo order for sgc123456789abc qty 2 to 110001")).toEqual({
      productId: "sgc123456789abc", quantity: 2, postalCode: "110001",
    });
    for (const message of [
      "how do I place a demo order", "order it", "buy two shoes", "do not place a demo order for sgc123456789abc",
      "if I place a demo order for sgc123456789abc", "confirm demo order for sgc123456789abc qty 11",
      "confirm demo order for sgc123456789abc qty 0", "confirm demo order for sgc123456789abc then refund it",
    ]) expect(parseConfirmedDemoOrder(message)).toBeNull();
  });

  it("only passes canonical public product filters, not free text, brand, contact, or order data", () => {
    const plan = publicCatalogPlan(parseAssistantQuery("Show headphones under 2000 from alice@example.test"));
    expect(plan).toContain("headphones");
    expect(plan).not.toContain("alice");
    expect(plan).not.toContain("example.test");
    expect(plan).not.toContain("brand");
    expect(publicCatalogPlan(parseAssistantQuery("Where is my order SG-ABCD-1234?"))).toBeNull();
  });

  it("allows one strict public catalog plan and rejects malformed, risky or oversized calls", () => {
    const call = (name: string, args: unknown) => ({ function: { name, arguments: args } });
    expect(isSingleCatalogSearchCall([call("search_products", { query: "headphones", limit: 4 })])).toBe(true);
    expect(isSingleCatalogSearchCall([call("search_products", '{"query":"headphones"}')])).toBe(true);
    for (const calls of [
      [], [call("get_order_status", { order_id: "SG-ABCD-1234" })], [call("search_products", { query: "x", user_id: "bob" })],
      [call("search_products", "not-json")], [call("search_products", { query: "x", limit: 500 })],
      [call("search_products", { query: "x", max_price: Infinity })],
      [call("search_products", { query: "x" }), call("search_products", { query: "y" })],
    ]) expect(isSingleCatalogSearchCall(calls)).toBe(false);
  });

  it("blocks explicit credentials and removes common private identifiers from catalog search", () => {
    expect(containsSensitiveCredentials("my OTP is 123456")).toBe(true);
    expect(containsSensitiveCredentials("card 4111 1111 1111 1111")).toBe(true);
    expect(containsSensitiveCredentials("What is your password reset policy?")).toBe(false);
    expect(redactCatalogPersonalData("shoes alice@example.test 9876543210 SG-ABCD-123456")).toBe("shoes");
  });

  it("derives delivery only from validated persisted demo event dates", () => {
    const event = (metadata: unknown, type = "demo.order_placed") => ({ type, metadata });
    expect(storedDemoEta([event({ etaFrom: "2027-01-01", etaTo: "2027-01-03" })])).toEqual({ from: "2027-01-01", to: "2027-01-03" });
    expect(storedDemoEta([event({ etaFrom: "2027-02-30", etaTo: "2027-03-03" })])).toBeNull();
    expect(storedDemoEta([event({ etaFrom: "2027-01-05", etaTo: "2027-01-03" })])).toBeNull();
    expect(storedDemoEta([event({ etaFrom: "2027-01-01", etaTo: "2027-01-03" }, "carrier.location")])).toBeNull();
    expect(storedDemoEta([])).toBeNull();
  });
});
