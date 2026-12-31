import { describe, expect, it } from "vitest";
import {
  buildPolicyContext,
  getPolicyBySlug,
  groupPoliciesByCategory,
  listPolicies,
  listPolicyDocs,
  parsePolicyMarkdown,
  searchPolicies,
} from "@/lib/policies";

const REQUIRED_SLUGS = [
  "refund",
  "cancellation",
  "returns",
  "shipping",
  "payments",
  "account",
  "privacy",
  "terms",
  "warranty",
  "cookies",
  "faq",
];

describe("policy documents", () => {
  it("ships every customer-facing policy document with valid frontmatter and sections", () => {
    const docs = listPolicyDocs();
    expect(docs.map((doc) => doc.slug).sort()).toEqual([...REQUIRED_SLUGS].sort());
    const today = new Date().toISOString().slice(0, 10);
    for (const doc of docs) {
      expect(doc.title.length).toBeGreaterThan(4);
      expect(doc.summary.length).toBeGreaterThan(20);
      expect(doc.category).toBeTruthy();
      expect(doc.aliases.length).toBeGreaterThan(0);
      expect(doc.sections.length).toBeGreaterThanOrEqual(3);
      expect(doc.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(doc.updatedAt <= today).toBe(true);
      expect(doc.readingMinutes).toBeGreaterThanOrEqual(1);
      for (const section of doc.sections) {
        expect(section.heading.length).toBeGreaterThan(2);
        expect(section.slug).toMatch(/^[a-z0-9-]+$/);
        expect(section.plainText.length).toBeGreaterThan(30);
      }
      const slugs = doc.sections.map((section) => section.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it("keeps key commercial facts consistent across documents", () => {
    const refund = getPolicyBySlug("refund")!;
    expect(refund.body).toContain("5–7 business days");
    expect(refund.body).toContain("₹99");
    expect(refund.body).toContain("₹79");
    expect(refund.body).toContain("₹999");

    const shipping = getPolicyBySlug("shipping")!;
    expect(shipping.body).toContain("₹79");
    expect(shipping.body).toContain("₹999");
    expect(shipping.body).toContain("2–4 business days");
    expect(shipping.body).toContain("4–7 business days");
    expect(shipping.body).toContain("48 hours");

    const returns = getPolicyBySlug("returns")!;
    expect(returns.body).toContain("7 days");
    expect(returns.body).toContain("48 hours");
    expect(returns.body).toContain("₹99");
    expect(returns.body).toContain("5–7 business days");

    const payments = getPolicyBySlug("payments")!;
    expect(payments.body).toContain("UPI");
    expect(payments.body).toContain("Razorpay");
    expect(payments.body).toContain("Stripe");
    expect(payments.body).toContain("Cash on Delivery");
    expect(payments.body).toContain("₹500");
    expect(payments.body).toContain("₹50,000");
    expect(payments.body).toContain("18%");
    expect(payments.body).toContain("35 minutes");

    const account = getPolicyBySlug("account")!;
    expect(account.body).toContain("10 characters");
    expect(account.body).toContain("30 minutes");
    expect(account.body).toContain("24 hours");

    const privacy = getPolicyBySlug("privacy")!;
    expect(privacy.body).toContain("external AI provider");
    expect(privacy.body.toLowerCase()).toContain("order history");
    expect(getPolicyBySlug("terms")!.body).toContain("external AI provider");
  });

  it("supports aliases and category grouping", () => {
    expect(getPolicyBySlug("money-back")?.slug).toBe("refund");
    expect(getPolicyBySlug("returns")?.slug).toBe("returns");
    expect(getPolicyBySlug("does-not-exist")).toBeNull();
    const groups = groupPoliciesByCategory(listPolicies());
    expect(groups.reduce((sum, group) => sum + group.policies.length, 0)).toBe(11);
    expect(groups.map((group) => group.category)).toContain("Orders & Payments");
  });

  it("rejects malformed policy markdown", () => {
    expect(() => parsePolicyMarkdown("no frontmatter here")).toThrow(/title or slug/);
  });
});

describe("policy retrieval", () => {
  const cases: Array<[string, string]> = [
    ["How long does a refund take?", "refund"],
    ["When will I get my money back?", "refund"],
    ["How do I cancel my order?", "cancellation"],
    ["Can I exchange a shirt for a different size?", "returns"],
    ["How long does delivery take to Mumbai?", "shipping"],
    ["Is Cash on Delivery available?", "payments"],
    ["Do you accept UPI?", "payments"],
    ["How do I reset my password?", "account"],
    ["What data do you share with the AI provider?", "privacy"],
    ["What are the terms of service?", "terms"],
    ["Is there a warranty on electronics?", "warranty"],
    ["Do you use cookies for analytics?", "cookies"],
    ["Where can I contact support?", "faq"],
  ];

  it.each(cases)("routes %j to the %s policy", (question, expectedSlug) => {
    const hits = searchPolicies(question, 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.slug).toBe(expectedSlug);
    expect(hits[0]!.href.startsWith(`/policies/${expectedSlug}`)).toBe(true);
    expect(hits[0]!.excerpt.length).toBeGreaterThan(20);
  });

  it("returns duration-focused excerpts for timeline questions", () => {
    const refund = searchPolicies("How long does a refund take?", 1)[0]!;
    expect(refund.excerpt).toContain("5–7 business days");
    expect(refund.heading?.toLowerCase()).toContain("timeline");

    const shipping = searchPolicies("How long does delivery take?", 1)[0]!;
    expect(shipping.slug).toBe("shipping");
    expect(shipping.excerpt).toMatch(/2–4 business days|4–7 business days/);
  });

  it("returns nothing for empty or stop-word-only queries and builds prompt context", () => {
    expect(searchPolicies("", 3)).toEqual([]);
    expect(searchPolicies("the and of", 3)).toEqual([]);
    const { context, citations } = buildPolicyContext("Do you accept UPI?", 2);
    expect(citations[0]!.slug).toBe("payments");
    expect(context).toContain("Payments Policy");
    expect(context).toContain("UPI");
  });
});
