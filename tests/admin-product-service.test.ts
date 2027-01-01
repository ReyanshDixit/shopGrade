import { beforeEach, expect, it, vi } from "vitest";
import { updateAdminProduct } from "@/lib/services/admin-product-service";

const { findFirst, transaction, lockVariant, updateProduct, updateVariant } = vi.hoisted(
  () => ({
    findFirst: vi.fn(),
    transaction: vi.fn(),
    lockVariant: vi.fn(),
    updateProduct: vi.fn(),
    updateVariant: vi.fn(),
  }),
);

vi.mock("@/lib/db", () => ({
  db: () => ({
    product: { findFirst, update: vi.fn() },
    $transaction: transaction,
  }),
}));
vi.mock("@/lib/services/product-service", () => ({
  getAdminProduct: vi.fn(),
  invalidateProductCache: vi.fn(),
}));
vi.mock("@/lib/services/audit-service", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/lib/queue/client", () => ({ enqueue: vi.fn(), QUEUE_NAMES: {} }));
vi.mock("@/lib/env", () => ({ isRedisConfigured: () => false }));

beforeEach(() => {
  vi.clearAllMocks();
  findFirst.mockResolvedValue({
    id: "product-1",
    slug: "product",
    status: "ACTIVE",
    basePrice: { toString: () => "10.00" },
    variants: [{ id: "variant-1", reserved: 1, compareAtPrice: null }],
  });
  lockVariant.mockImplementation((parts: TemplateStringsArray) => Promise.resolve(
    parts.join(" ").includes('FROM "Product"') ? [{ id: "product-1" }] : [{ reserved: 2 }],
  ));
  transaction.mockImplementation((callback) =>
    callback({
      $queryRaw: lockVariant,
      product: { update: updateProduct },
      productVariant: { update: updateVariant },
    }),
  );
});

it("rechecks reserved stock under a row lock before lowering inventory", async () => {
  await expect(
    updateAdminProduct(
      { id: "admin-1", role: "ADMIN" },
      "product-1",
      { stock: 1 },
    ),
  ).rejects.toMatchObject({ status: 409 });

  expect(lockVariant).toHaveBeenCalledTimes(2);
  expect(lockVariant.mock.calls[0]?.[0].join(" ")).toContain('FROM "Product"');
  expect(lockVariant.mock.calls[1]?.[0].join(" ")).toContain('FROM "ProductVariant"');
  expect(updateProduct).not.toHaveBeenCalled();
  expect(updateVariant).not.toHaveBeenCalled();
});
