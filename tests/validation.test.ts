import { describe, expect, it } from "vitest";
import {
  adminProductCreateSchema,
  adminProductUpdateSchema,
  cartItemAddSchema,
  cartItemUpdateSchema,
  checkoutSchema,
  finalizeImageSchema,
  loginSchema,
  passwordIssues,
  presignImageSchema,
  registerSchema,
} from "@/lib/validation/schemas";
import { buildProductImageKey } from "@/lib/storage/s3";

describe("auth and cart schemas", () => {
  it("normalises registration input", () => {
    const parsed = registerSchema.parse({
      name: "  Rohan Sharma ",
      email: "  ROHAN@Example.COM ",
      password: "ShopGrade#2026",
    });
    expect(parsed).toEqual({
      name: "Rohan Sharma",
      email: "rohan@example.com",
      password: "ShopGrade#2026",
    });
    expect(registerSchema.safeParse({ name: "R", email: "x@y.co", password: "abcdefghij" }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ name: "Rohan", email: "not-an-email", password: "abcdefghij" }).success).toBe(
      false,
    );
  });

  it("reports password policy gaps", () => {
    expect(passwordIssues("short")).toEqual([
      "at least 10 characters",
      "one uppercase letter",
      "one number",
    ]);
    expect(passwordIssues("abcdefghij")).toEqual(["one uppercase letter", "one number"]);
    expect(passwordIssues("ShopGrade#2026")).toEqual([]);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });

  it("coerces and bounds cart quantities", () => {
    expect(cartItemAddSchema.parse({ variantId: "v1", quantity: "3" })).toEqual({
      variantId: "v1",
      quantity: 3,
    });
    expect(cartItemAddSchema.parse({ variantId: "v1" }).quantity).toBe(1);
    expect(cartItemAddSchema.safeParse({ variantId: "v1", quantity: 11 }).success).toBe(false);
    expect(cartItemAddSchema.safeParse({ variantId: "v1", quantity: 0 }).success).toBe(false);
    expect(cartItemUpdateSchema.safeParse({ quantity: 0 }).success).toBe(true);
    expect(cartItemUpdateSchema.safeParse({ quantity: 11 }).success).toBe(false);
  });
});

describe("checkout schema", () => {
  const address = {
    fullName: "Rohan Sharma",
    phone: "+91 98765 43210",
    line1: "14, Palm Grove Apartments",
    city: "Bengaluru",
    state: "Karnataka",
    postalCode: "560038",
  };

  it("defaults country to IN and accepts optional fields", () => {
    const parsed = checkoutSchema.parse({ shippingAddress: address });
    expect(parsed.shippingAddress.country).toBe("IN");
    expect(parsed.shippingAddress.line2).toBeUndefined();
    expect(parsed.notes).toBeUndefined();
  });

  it("rejects malformed phone and postal codes", () => {
    expect(
      checkoutSchema.safeParse({ shippingAddress: { ...address, phone: "abc" } }).success,
    ).toBe(false);
    expect(
      checkoutSchema.safeParse({ shippingAddress: { ...address, postalCode: "!" } }).success,
    ).toBe(false);
    expect(
      checkoutSchema.safeParse({ shippingAddress: { ...address, line1: "x" } }).success,
    ).toBe(false);
  });

  it("normalises optional email and empty notes", () => {
    const parsed = checkoutSchema.parse({
      shippingAddress: address,
      email: "  Buyer@Example.com ",
      notes: "",
    });
    expect(parsed.email).toBe("buyer@example.com");
    expect(parsed.notes).toBe("");
  });
});

describe("admin product schemas", () => {
  const valid = {
    name: "Everyday Tee",
    description: "A soft, breathable cotton t-shirt for daily wear.",
    brand: "Wovenly",
    categoryId: "cat_1",
    status: "ACTIVE",
    tags: ["new"],
    price: "799.50",
    compareAtPrice: "1299",
    stock: "40",
    sku: "sg-tee-001",
  };

  it("coerces numeric fields and uppercases SKU", () => {
    const parsed = adminProductCreateSchema.parse(valid);
    expect(parsed.price).toBe(799.5);
    expect(parsed.stock).toBe(40);
    expect(parsed.sku).toBe("SG-TEE-001");
    expect(parsed.weightGrams).toBe(0);
  });

  it("rejects invalid SKUs, slugs and negative stock", () => {
    expect(adminProductCreateSchema.safeParse({ ...valid, sku: "A!" }).success).toBe(false);
    expect(adminProductCreateSchema.safeParse({ ...valid, slug: "Bad Slug" }).success).toBe(false);
    expect(adminProductCreateSchema.safeParse({ ...valid, stock: -1 }).success).toBe(false);
    expect(adminProductCreateSchema.safeParse({ ...valid, price: 0 }).success).toBe(false);
  });

  it("allows clearing compare-at price on update", () => {
    const parsed = adminProductUpdateSchema.parse({ compareAtPrice: null });
    expect(parsed.compareAtPrice).toBeNull();
    expect(adminProductUpdateSchema.parse({}).compareAtPrice).toBeUndefined();
  });

  it("validates image presign and finalize payloads", () => {
    expect(presignImageSchema.safeParse({ contentType: "image/gif", size: 100 }).success).toBe(false);
    expect(presignImageSchema.safeParse({ contentType: "image/webp", size: 9 * 1024 * 1024 }).success).toBe(
      false,
    );
    expect(presignImageSchema.parse({ contentType: "image/png", size: "2048" }).size).toBe(2048);
    expect(
      finalizeImageSchema.safeParse({ key: "products/p1/photo.png", alt: "Front", position: 1 }).success,
    ).toBe(true);
    expect(finalizeImageSchema.safeParse({ key: "../secrets/photo.png" }).success).toBe(false);
  });
});

describe("storage object keys", () => {
  it("builds product-scoped keys with allowlisted extensions", () => {
    const key = buildProductImageKey("sgprod00000001", "image/jpeg");
    expect(key).toMatch(/^products\/sgprod00000001\/[0-9a-f-]{36}\.jpg$/);
    expect(buildProductImageKey("sgprod00000001", "image/avif").endsWith(".avif")).toBe(true);
  });

  it("rejects unsupported content types and unsafe product ids", () => {
    expect(() => buildProductImageKey("sgprod00000001", "image/svg+xml")).toThrow(
      "Unsupported image type",
    );
    expect(() => buildProductImageKey("../../etc/passwd", "image/png")).toThrow("Invalid product id");
  });
});
