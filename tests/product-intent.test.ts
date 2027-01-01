import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { explicitProductNameConstraint, matchesProductNameConstraint } from "@/lib/search/product-intent";
import { retrieveCatalogProducts } from "@/lib/ai/grade/evaluation";
import type { CatalogFile } from "@/lib/catalog/catalog";

const catalog = JSON.parse(readFileSync("data/catalog/shopgrade-demo-catalog.json", "utf8")) as CatalogFile;

describe("explicit product type precision", () => {
  it("does not treat a headphone splitter as headphones", () => {
    const rule = explicitProductNameConstraint("headphones under 2000");
    expect(matchesProductNameConstraint("AmazonBasics Headphone Splitter", rule)).toBe(false);
    expect(matchesProductNameConstraint("Wireless headphones", rule)).toBe(true);
    expect(explicitProductNameConstraint("headphone splitter")).toBeNull();
    const { hits } = retrieveCatalogProducts(catalog.products, "headphones under 2000");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => matchesProductNameConstraint(hit.product.name, rule))).toBe(true);
  });

  it("returns dog food rather than a pet bed or food dish", () => {
    const rule = explicitProductNameConstraint("dog food");
    expect(matchesProductNameConstraint("Foam Pet Bed for Cats or Dogs", rule)).toBe(false);
    expect(matchesProductNameConstraint("Dog Food Bowl", rule)).toBe(false);
    expect(explicitProductNameConstraint("dog food bowl")).toBeNull();
    expect(matchesProductNameConstraint("Whole Paws Dry Dog Food", rule)).toBe(true);
    const { hits } = retrieveCatalogProducts(catalog.products, "dog food");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => matchesProductNameConstraint(hit.product.name, rule))).toBe(true);
  });
});
