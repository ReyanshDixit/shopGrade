import { expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { toProductCard, type ProductCardPayload } from "@/lib/services/product-service";

const variant = (price: string, compareAtPrice: string | null) => ({ price: new Prisma.Decimal(price), compareAtPrice: compareAtPrice === null ? null : new Prisma.Decimal(compareAtPrice), stock: 10, reserved: 0 });
const card = (...variants: ReturnType<typeof variant>[]) => toProductCard({ id: "p", name: "Product", slug: "product", brand: "Brand", basePrice: new Prisma.Decimal("100"), currency: "INR", rating: new Prisma.Decimal(0), reviewCount: 0, tags: [], catalogSource: "DEMO", images: [], category: { name: "Clothes", slug: "clothes" }, variants } as unknown as ProductCardPayload);

it("does not borrow a compare-at price from another variant", () => { expect(card(variant("100", null), variant("150", "200")).compareAtPriceMinor).toBeNull(); });
it("uses a valid compare-at price for the displayed price", () => { expect(card(variant("100", "120"), variant("150", "200")).compareAtPriceMinor).toBe(12000); });
it("omits invalid and unpaired compare-at prices", () => { expect(card(variant("100", "100")).compareAtPriceMinor).toBeNull(); expect(card(variant("150", "200")).compareAtPriceMinor).toBeNull(); });
it("preserves catalog provenance in storefront data", () => { expect(card(variant("100", null)).catalogSource).toBe("DEMO"); });
