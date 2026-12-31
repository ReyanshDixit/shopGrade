import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CatalogFile } from "@/lib/catalog/catalog";
import {
  DEFAULT_RETRIEVAL_EVAL_CASES,
  evaluateCatalogRetrieval,
  evaluateGrounding,
  productCategorySlug,
  retrieveCatalogProducts,
} from "@/lib/ai/grade/evaluation";
import { validateGroundedReply } from "@/lib/ai/llm";

const dataset = JSON.parse(
  readFileSync(path.join(process.cwd(), "data/catalog/shopgrade-demo-catalog.json"), "utf8"),
) as CatalogFile;

describe("Grade RAG evaluation", () => {
  it("meets hit-rate, MRR and scope-precision thresholds across aisles and fashion hierarchy", () => {
    const report = evaluateCatalogRetrieval(dataset.products, DEFAULT_RETRIEVAL_EVAL_CASES, {
      k: 4,
      hitRateThreshold: 0.95,
      mrrThreshold: 0.9,
    });
    expect(report.cases).toBe(14);
    expect(report.hitRate).toBeGreaterThanOrEqual(0.95);
    expect(report.mrr).toBeGreaterThanOrEqual(0.9);
    expect(report.meanScopePrecision).toBeGreaterThanOrEqual(0.95);
    expect(report.passed).toBe(true);
  });

  it("keeps category scope strict for hierarchy queries and empty for impossible branches", () => {
    const girls = retrieveCatalogProducts(dataset.products, "girls dresses", { k: 4 });
    expect(girls.categorySlugs).toEqual(["girls-dresses"]);
    expect(girls.hits.length).toBeGreaterThan(0);
    expect(girls.hits.every((hit) => hit.categorySlug === "girls-dresses")).toBe(true);

    const impossible = retrieveCatalogProducts(dataset.products, "men dresses", { k: 4 });
    expect(impossible.hits).toEqual([]);

    const electronics = retrieveCatalogProducts(dataset.products, "headphones under 2000", { k: 4 });
    expect(electronics.hits.every((hit) => hit.categorySlug === "electronics")).toBe(true);
    expect(productCategorySlug(dataset.products.find((p) => p.category === "fashion")!)).toMatch(
      /^(men|women|boys|girls)-/,
    );
  });

  it("flags invented rupee amounts and order numbers in a reply", () => {
    const facts = "1. AmazonBasics Headphones — ₹1,499, rating 4.2. Order SG-ABC123-XY9999 is Shipped.";
    expect(evaluateGrounding("AmazonBasics Headphones costs ₹1,499. Order SG-ABC123-XY9999 is Shipped.", facts)).toEqual({
      grounded: true,
      inventedAmounts: [],
      inventedOrderNumbers: [],
    });
    const invented = evaluateGrounding("Only ₹99 today! Order SG-ZZZ999-AA1111 ships now.", facts);
    expect(invented.grounded).toBe(false);
    expect(invented.inventedAmounts).toEqual(["99"]);
    expect(invented.inventedOrderNumbers).toEqual(["SG-ZZZ999-AA1111"]);
    expect(validateGroundedReply("Only ₹99 today!", facts)).toBeNull();
  });
});
