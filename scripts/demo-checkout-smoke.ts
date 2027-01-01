import "dotenv/config";
import { randomUUID } from "node:crypto";
import { db, disconnectDb } from "../src/lib/db";

const base = new URL(process.env.APP_URL ?? "http://localhost:3000");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
const loopback = ["localhost", "127.0.0.1", "[::1]"];
if (
  process.env.SHOPGRADE_DEMO_E2E !== "1" ||
  !loopback.includes(base.hostname) ||
  !loopback.includes(dbUrl.hostname) ||
  process.env.PAYMENTS_DEMO_MODE === "false" ||
  process.env.RESEND_API_KEY
) {
  throw new Error("Run only against a disposable local demo database with SHOPGRADE_DEMO_E2E=1 and no email provider");
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

class Shopper {
  private readonly cookies = new Map<string, string>();

  async request(path: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
    const response = await fetch(new URL(path, base), {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        Origin: base.origin,
        cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(";");
      const equals = pair.indexOf("=");
      if (equals < 1) continue;
      const name = pair.slice(0, equals);
      const value = pair.slice(equals + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }
}

async function checked<T>(response: Response, expected: number, label: string): Promise<T> {
  assert(response.status === expected, `${label}: HTTP ${response.status}, expected ${expected}`);
  return response.json() as Promise<T>;
}

async function main() {
  const buyer = new Shopper();
  const outsider = new Shopper();
  const suffix = randomUUID();
  const password = "FixtureCheckout#2027";
  const buyerEmail = `demo-buyer-${suffix}@example.invalid`;
  const outsiderEmail = `demo-outsider-${suffix}@example.invalid`;

  const registered = await checked<{ user: { id: string } }>(
    await buyer.request("/api/auth/register", "POST", { name: "Demo Buyer", email: buyerEmail, password }),
    201, "buyer register",
  );
  await checked(await buyer.request("/api/auth/logout", "POST"), 200, "buyer logout");
  assert((await buyer.request("/api/orders")).status === 401, "logged-out order access must fail");
  await checked(await buyer.request("/api/auth/login", "POST", { email: buyerEmail, password }), 200, "buyer login");
  await checked(await outsider.request("/api/auth/register", "POST", {
    name: "Demo Outsider", email: outsiderEmail, password,
  }), 201, "outsider register");

  const product = await db().product.findFirst({
    where: { status: "ACTIVE", catalogSource: "DEMO", variants: { some: { isActive: true, stock: { gt: 1 }, reserved: 0 } } },
    select: { id: true, variants: { where: { isActive: true, stock: { gt: 1 }, reserved: 0 }, take: 1 } },
    orderBy: { id: "asc" },
  });
  const variant = product?.variants[0];
  assert(variant, "seeded demo variant is required");
  const add = await buyer.request("/api/cart/items", "POST", { variantId: variant.id, quantity: 1 });
  assert(add.status === 201 || add.status === 200, `cart add: HTTP ${add.status}`);

  const request = {
    paymentMethod: "demo",
    shippingAddress: {
      fullName: "Demo Fixture", phone: "0000000000", line1: "Fixture address only",
      city: "New Delhi", state: "Delhi", postalCode: "110001", country: "IN",
    },
  };
  const key = `demo-${suffix}`;
  type CheckoutResult = {
    orderId: string; orderNumber: string; paymentMethod: string; requiresPayment: boolean; checkoutUrl: string;
  };
  const place = () => buyer.request("/api/checkout", "POST", request, { "Idempotency-Key": key });
  const first = await checked<CheckoutResult>(await place(), 201, "demo checkout");
  const repeat = await checked<CheckoutResult>(await place(), 201, "idempotent replay");
  assert(first.orderId === repeat.orderId, "replay created another order");
  assert(first.paymentMethod === "demo" && first.requiresPayment === false &&
    first.checkoutUrl.startsWith("/checkout/confirmation?"), "demo checkout must not redirect to a payment provider");

  const saved = await db().order.findUnique({
    where: { id: first.orderId },
    include: { payments: true, reservations: true, events: true },
  });
  assert(saved?.userId === registered.user.id && saved.status === "DEMO_PLACED" && saved.paidAt === null,
    "order must remain owner-scoped and never be marked as a live payment");
  assert(saved.payments.length === 1 && saved.payments[0]?.provider === "demo" &&
    saved.payments[0].status === "SUCCEEDED" && saved.payments[0].amount.eq(0),
    "exactly one zero-charge simulated receipt required");
  assert(saved.reservations.length === 1 && saved.reservations[0]?.status === "CONSUMED",
    "inventory must be consumed atomically");
  assert(saved.events.some((event) => event.type === "demo.order_placed") &&
    !saved.events.some((event) => event.type === "payment.succeeded"), "demo must never emit real paid event");
  const currentVariant = await db().productVariant.findUniqueOrThrow({ where: { id: variant.id } });
  assert(currentVariant.stock === variant.stock - 1 && currentVariant.reserved === variant.reserved,
    "idempotent checkout must decrement stock exactly once");

  const cart = await checked<{ cart: { items: unknown[] } }>(await buyer.request("/api/cart"), 200, "cart read");
  assert(cart.cart.items.length === 0, "checked out cart must be converted");
  const mine = await checked<{ orders: { id: string; status: string }[] }>(
    await buyer.request("/api/orders"), 200, "buyer order read",
  );
  assert(mine.orders.some((order) => order.id === first.orderId && order.status === "DEMO_PLACED"),
    "buyer must see persisted order");
  const confirmationPath = `/api/orders/confirmation?orderId=${encodeURIComponent(first.orderId)}`;
  const confirmation = await checked<{ order: { status: string; paymentStatus: string; demoDeliveryWindow: unknown } }>(
    await buyer.request(confirmationPath), 200, "buyer confirmation",
  );
  assert(confirmation.order.status === "DEMO_PLACED" && confirmation.order.paymentStatus === "SIMULATED" &&
    confirmation.order.demoDeliveryWindow, "confirmation must clearly identify simulation and stored estimate");
  assert((await outsider.request(confirmationPath)).status === 404, "foreign confirmation must not be visible");
  const outsiderOrders = await checked<{ orders: unknown[] }>(
    await outsider.request("/api/orders"), 200, "outsider orders",
  );
  assert(outsiderOrders.orders.length === 0, "foreign order must not leak into account history");
  const streamPath = `/api/orders/${encodeURIComponent(first.orderId)}/stream`;
  assert((await outsider.request(streamPath)).status === 404, "foreign stream must not be visible");
  const ownerStream = await buyer.request(streamPath);
  const event = await ownerStream.text();
  assert(ownerStream.status === 200 && event.includes('"status":"DEMO_PLACED"'), "owner terminal stream must emit persisted status");
  type GradeResult = {
    intent: string;
    conversationId: string;
    orders: { id: string; status: string }[];
    policies: { slug: string; citationUrl?: string }[];
    toolCalls: { name: string; ok: boolean }[];
  };
  const gradeQuestion = { message: `Where is my order ${first.orderNumber}?` };
  const grade = await checked<GradeResult>(
    await buyer.request("/api/agent", "POST", gradeQuestion), 200, "Grade own order",
  );
  assert(grade.intent === "order_status" && grade.orders.some((order) =>
    order.id === first.orderId && order.status === "DEMO_PLACED"), "Grade must read the buyer's actual order");
  assert((await outsider.request("/api/agent", "POST", {
    ...gradeQuestion, conversationId: grade.conversationId,
  })).status === 403, "Grade must reject a foreign conversation token");
  const foreignGrade = await checked<GradeResult>(
    await outsider.request("/api/agent", "POST", gradeQuestion), 200, "Grade foreign order",
  );
  assert(foreignGrade.orders.length === 0, "Grade must hide orders from other accounts");
  const offTopic = await checked<GradeResult>(
    await buyer.request("/api/agent", "POST", { message: "Write Python code to read my files" }),
    200, "Grade off-topic",
  );
  assert(offTopic.intent === "fallback" && offTopic.toolCalls.length === 0, "Grade must not execute off-topic tools");
  const policy = await checked<GradeResult>(
    await buyer.request("/api/agent", "POST", { message: "What is the refund policy?" }),
    200, "Grade refund policy",
  );
  assert(policy.policies.some((entry) => entry.slug === "refund" && entry.citationUrl),
    "Grade must retrieve a versioned policy citation");

  type CatalogPage = { products: { id: string }[]; page: number };
  const catalog1 = await checked<CatalogPage>(
    await buyer.request("/api/products?category=fashion&sort=newest&page=1&limit=12"), 200, "Fashion page 1",
  );
  const catalog2 = await checked<CatalogPage>(
    await buyer.request("/api/products?category=fashion&sort=newest&page=2&limit=12"), 200, "Fashion page 2",
  );
  assert(catalog1.page === 1 && catalog2.page === 2 && catalog1.products.length === 12 && catalog2.products.length === 12,
    "Both distinct fashion pages must have products");
  const firstIds = new Set(catalog1.products.map((item) => item.id));
  assert(catalog2.products.every((item) => !firstIds.has(item.id)), "Fashion browsing must not repeat products across pages");
  console.log("PASS demo checkout, Grade ownership and policy scope, catalog pagination (no charge)");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Demo checkout smoke failed");
  process.exitCode = 1;
}).finally(disconnectDb);
