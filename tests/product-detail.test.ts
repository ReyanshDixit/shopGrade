import { Prisma } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { getProductBySlug } from "@/lib/services/product-service";

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => ({ product: { findFirst } }) }));
vi.mock("@/lib/cache", () => ({
  cacheAside: (_key: string, _ttl: number, load: () => Promise<unknown>) => load(),
  cacheTtl: { product: 60 },
}));

const v = (price: string, compare: string | null) => ({
  id: price,
  sku: price,
  name: price,
  attributes: {},
  price: new Prisma.Decimal(price),
  compareAtPrice: compare === null ? null : new Prisma.Decimal(compare),
  stock: 10,
  reserved: 0,
});

const product = (
  variants: ReturnType<typeof v>[],
  catalogSource: "DEMO" | "UNVERIFIED" | "SUPPLIER" = "DEMO",
) => ({
  id: "p",
  name: "Test",
  slug: "test",
  brand: "Test",
  description: "Test",
  basePrice: new Prisma.Decimal("100"),
  currency: "USD",
  rating: 0,
  reviewCount: 0,
  images: [],
  tags: [],
  catalogSource,
  category: { id: "c", name: "Clothes", slug: "clothes" },
  specs: {},
  variants,
});

it("validates compare-at against each variant", async () => {
  findFirst.mockResolvedValue(product([v("150", "120"), v("80", "90")]));
  const result = await getProductBySlug("test");
  expect(result?.variants.map((item) => item.compareAtPriceMinor)).toEqual([null, 9000]);
  expect(result?.compareAtPriceMinor).toBeNull();
});

it("pairs the base price with a matching variant", async () => {
  findFirst.mockResolvedValue(product([v("100", "140"), v("150", "200")]));
  const result = await getProductBySlug("test");
  expect(result?.compareAtPriceMinor).toBe(14000);
});

it("reports demo listings as purchasable and unverified listings as blocked", async () => {
  findFirst.mockResolvedValue(product([v("100", null)], "DEMO"));
  expect((await getProductBySlug("test"))?.purchasable).toBe(true);

  findFirst.mockResolvedValue(product([v("100", null)], "UNVERIFIED"));
  expect((await getProductBySlug("test"))?.purchasable).toBe(false);
});
