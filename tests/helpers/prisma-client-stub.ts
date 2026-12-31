// Test stub used only when the generated Prisma client is absent
// (engine download unavailable). CI generates the real client and
// vitest.config.ts then does not alias to this file.
export class PrismaClient {
  $connect() {}
  $disconnect() {}
  $transaction(fn: unknown) { return typeof fn === "function" ? (fn as (tx: unknown) => unknown)(this) : Promise.all(fn as unknown[]); }
}
class Decimal {
  constructor(private value: number | string) {}
  toString() { return String(this.value); }
  toNumber() { return Number(this.value); }
  div(other: number | string) { return new Decimal(Number(this.value) / Number(other)); }
  mul(other: number | string) { return new Decimal(Number(this.value) * Number(other)); }
  plus(other: number | string) { return new Decimal(Number(this.value) + Number(other)); }
  minus(other: number | string) { return new Decimal(Number(this.value) - Number(other)); }
}
class PrismaClientKnownRequestError extends Error {
  code: string;
  constructor(message: string, opts: { code: string }) { super(message); this.code = opts.code; }
}
export const Prisma = {
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
  join: (values: unknown[]) => values,
  empty: {},
  raw: (value: string) => ({ raw: value }),
  Decimal,
  PrismaClientKnownRequestError,
};
export const Role = { CUSTOMER: "CUSTOMER", SELLER: "SELLER", ADMIN: "ADMIN" };
export const OrderStatus = { DEMO_PLACED: "DEMO_PLACED", PENDING: "PENDING", PAID: "PAID", PROCESSING: "PROCESSING", SHIPPED: "SHIPPED", OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY", DELIVERED: "DELIVERED", CANCELLED: "CANCELLED", REFUNDED: "REFUNDED" };
export const CatalogSource = { DEMO: "DEMO", SUPPLIER: "SUPPLIER", UNVERIFIED: "UNVERIFIED" };
export const ProductStatus = { ACTIVE: "ACTIVE", DRAFT: "DRAFT", ARCHIVED: "ARCHIVED" };
export const ReservationStatus = { ACTIVE: "ACTIVE", CONSUMED: "CONSUMED", RELEASED: "RELEASED", EXPIRED: "EXPIRED" };
