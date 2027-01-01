import "dotenv/config";
import Stripe from "stripe";
import sharp from "sharp";

const BASE_URL = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || "admin@shopgrade.local";
const SELLER_EMAIL = process.env.SEED_SELLER_EMAIL || "seller@shopgrade.local";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "";
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "";
if (!ADMIN_PASSWORD || !DEMO_PASSWORD) throw new Error("Set local fixture seed passwords before this test");
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || "whsec_local_test_secret";
const testHost = new URL(BASE_URL).hostname;
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(testHost) ||
  process.env.PAYMENTS_DEMO_MODE !== "false" ||
  !process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")
) {
  throw new Error("Use this historical provider contract test only with a local isolated deployment and Stripe test credentials");
}


const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_123", {
  telemetry: false,
  typescript: true,
});

interface ApiResponse<T> {
  status: number;
  body: T;
  headers: Headers;
}

class Client {
  cookies = new Map<string, string>();

  setCookie(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  clone(): Client {
    const copy = new Client();
    copy.cookies = new Map(this.cookies);
    return copy;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<ApiResponse<T>> {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    if (this.cookies.size > 0) {
      headers.set(
        "cookie",
        [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; "),
      );
    }
    const response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers,
      redirect: "manual",
    });
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const [pair, ...attributes] = raw.split(";");
      if (!pair) continue;
      const separator = pair.indexOf("=");
      if (separator <= 0) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      const expired = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
      if (!value || expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return { status: response.status, body: body as T, headers: response.headers };
  }

  get<T>(path: string, headers?: HeadersInit) {
    return this.request<T>(path, { method: "GET", headers });
  }

  post<T>(path: string, body?: unknown, headers?: HeadersInit) {
    return this.request<T>(path, {
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers,
    });
  }

  patch<T>(path: string, body: unknown, headers?: HeadersInit) {
    return this.request<T>(path, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers,
    });
  }
}

interface UserPayload {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface LoginResponse {
  user: UserPayload;
  mergedCart?: boolean;
}

interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  status: string;
  basePriceMinor: number;
  images: { id: string; url: string; alt: string; status: string; width: number; height: number }[];
  variants: {
    id: string;
    sku: string;
    name: string;
    stock: number;
    reserved: number;
    isActive: boolean;
  }[];
}

interface CartResponse {
  cart: {
    id: string | null;
    itemCount: number;
    subtotalMinor: number;
    discountMinor: number;
    shippingMinor: number;
    taxMinor: number;
    totalMinor: number;
    items: { id: string; variantId: string; quantity: number; unitPriceMinor: number }[];
  };
}

interface CheckoutResponse {
  orderId: string;
  orderNumber: string;
  checkoutUrl: string;
  totalMinor: number;
  currency: string;
}

interface OrdersResponse {
  orders: {
    id: string;
    orderNumber: string;
    status: string;
    totalMinor: number;
    paymentStatus?: string;
    itemCount?: number;
  }[];
}

interface WebhookResponse {
  received?: boolean;
  duplicate?: boolean;
  result?: string;
  error?: { code?: string; message?: string };
}

interface ProductDetailResponse {
  product: {
    id: string;
    slug: string;
    name: string;
    image: string | null;
    images: { id: string; url: string; alt: string }[];
    variants: { id: string; available: number; inStock: boolean }[];
  };
}

interface ProductListResponse {
  products: { id: string; slug: string }[];
  total: number;
  backend: string;
}

const results: { name: string; ok: boolean }[] = [];

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shippingAddress() {
  return {
    fullName: "E2E Buyer",
    phone: "+91 98765 43210",
    line1: "14, Palm Grove Apartments",
    line2: "Indiranagar 100 Feet Road",
    city: "Bengaluru",
    state: "Karnataka",
    postalCode: "560038",
    country: "IN",
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name} — ${errorMessage(error)}`);
    throw error;
  }
}

async function sendWebhook(event: Record<string, unknown>): Promise<ApiResponse<WebhookResponse>> {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });
  const response = await fetch(`${BASE_URL}/api/payments/webhook/stripe`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: payload,
  });
  const body = (await response.json()) as WebhookResponse;
  return { status: response.status, body, headers: response.headers };
}

async function getAdminProduct(admin: Client, productId: string): Promise<AdminProduct> {
  const response = await admin.get<{ product: AdminProduct }>(`/api/admin/products/${productId}`);
  ensure(response.status === 200, `Expected admin product 200, received ${response.status}`);
  return response.body.product;
}

async function main(): Promise<void> {
  console.log(`ShopGrade API end-to-end test against ${BASE_URL}\n`);
  const suffix = `e2e${Date.now().toString(36)}`;
  const admin = new Client();
  const buyer = new Client();
  const seller = new Client();
  let productId = "";
  let exclusiveProductId = "";
  let variantId = "";
  let slug = "";
  let orderId = "";
  let orderNumber = "";
  let totalMinor = 0;

  await step("security headers on storefront", async () => {
    const response = await fetch(`${BASE_URL}/`, { redirect: "manual" });
    ensure(response.status === 200, `Home page returned ${response.status}`);
    ensure(Boolean(response.headers.get("content-security-policy")), "Missing CSP header");
    ensure(response.headers.get("x-frame-options") === "DENY", "Missing X-Frame-Options DENY");
    ensure(response.headers.get("x-content-type-options") === "nosniff", "Missing nosniff header");
    ensure(response.headers.get("referrer-policy") === "strict-origin-when-cross-origin", "Missing referrer policy");
    ensure(response.headers.get("permissions-policy")?.includes("camera=()") ?? false, "Missing permissions policy");
    ensure(!response.headers.has("x-powered-by"), "x-powered-by header should be disabled");
  });

  await step("admin login and rate-limited auth cookie issuance", async () => {
    const response = await admin.post<LoginResponse>("/api/auth/login", {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    });
    ensure(response.status === 200, `Login returned ${response.status}`);
    ensure(response.body.user.role === "ADMIN", "Admin role missing from login response");
    ensure(Boolean(admin.cookie("sg_access")), "Access cookie was not set");
    ensure(Boolean(admin.cookie("sg_refresh")), "Refresh cookie was not set");
    const me = await admin.get<{ user: UserPayload }>("/api/auth/me");
    ensure(me.status === 200 && me.body.user.email === ADMIN_EMAIL, "Authenticated /me failed");
  });

  await step("admin product create, draft visibility and activation", async () => {
    const categories = await admin.get<{ categories: { id: string; name: string }[] }>(
      "/api/admin/categories",
    );
    ensure(categories.status === 200 && categories.body.categories.length > 0, "No categories returned");
    const categoryId = categories.body.categories[0]!.id;
    const sku = `SG-${suffix.toUpperCase()}`.slice(0, 40);
    slug = `e2e-product-${suffix}`;
    const created = await admin.post<{ product: AdminProduct }>("/api/admin/products", {
      name: `E2E Test Product ${suffix}`,
      slug,
      description: "A deterministic end-to-end test product created by the API test suite.",
      brand: "ShopGrade Labs",
      categoryId,
      status: "DRAFT",
      catalogSource: "SUPPLIER",
      tags: ["e2e"],
      price: 1299.5,
      compareAtPrice: 1599,
      stock: 5,
      sku,
      weightGrams: 450,
    });
    ensure(created.status === 201, `Product create returned ${created.status}: ${JSON.stringify(created.body)}`);
    const product = created.body.product;
    productId = product.id;
    variantId = product.variants[0]!.id;
    ensure(product.status === "DRAFT", "Created product should be DRAFT");
    ensure(product.variants[0]!.stock === 5, "Initial stock should be 5");

    const draftDetail = await admin.get<ProductDetailResponse>(`/api/products/${slug}`);
    ensure(draftDetail.status === 404, `Draft product should be hidden from storefront, got ${draftDetail.status}`);

    const activated = await admin.patch<{ product: AdminProduct }>(`/api/admin/products/${productId}`, {
      status: "ACTIVE",
      name: `E2E Test Product ${suffix} Updated`,
      tags: ["e2e", "featured"],
    });
    ensure(activated.status === 200, `Product activation returned ${activated.status}`);
    ensure(activated.body.product.status === "ACTIVE", "Product status was not updated to ACTIVE");
    ensure(activated.body.product.name.endsWith("Updated"), "Product name was not updated");
  });

  await step("search worker syncs the activated product", async () => {
    let found = false;
    let backend = "";
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await admin.get<ProductListResponse>(
        `/api/products?q=${encodeURIComponent(suffix)}&limit=12`,
      );
      backend = response.body.backend;
      if (response.status === 200 && response.body.products.some((item) => item.id === productId)) {
        found = true;
        break;
      }
      await sleep(500);
    }
    ensure(found, `Activated product did not become searchable (backend=${backend})`);
  });

  await step("image presign, upload, worker processing and CDN delivery", async () => {
    const png = await sharp({
      create: { width: 800, height: 800, channels: 3, background: { r: 15, g: 61, b: 46 } },
    })
      .png()
      .toBuffer();
    const presign = await admin.post<{
      uploadUrl: string;
      key: string;
      headers: Record<string, string>;
    }>(`/api/admin/products/${productId}/images/presign`, {
      contentType: "image/png",
      size: png.length,
    });
    ensure(presign.status === 200, `Presign returned ${presign.status}: ${JSON.stringify(presign.body)}`);
    const upload = await fetch(presign.body.uploadUrl, {
      method: "PUT",
      headers: presign.body.headers,
      body: png,
    });
    ensure(upload.ok, `Object storage rejected upload with ${upload.status}`);
    const finalized = await admin.post<{ imageId: string; status: string; queued: boolean }>(
      `/api/admin/products/${productId}/images/finalize`,
      { key: presign.body.key, alt: "E2E product image", position: 0 },
    );
    ensure(finalized.status === 201, `Finalize returned ${finalized.status}: ${JSON.stringify(finalized.body)}`);
    ensure(finalized.body.queued, "Image job was not queued");

    let image: AdminProduct["images"][number] | undefined;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const detail = await getAdminProduct(admin, productId);
      image = detail.images.find((item) => item.id === finalized.body.imageId);
      if (image?.status === "READY" || image?.status === "FAILED") break;
      await sleep(500);
    }
    ensure(image?.status === "READY", `Image processing ended in status ${image?.status ?? "missing"}`);
    ensure(image.width > 0 && image.height > 0, "Processed image dimensions missing");
    ensure(image.url.endsWith(".webp"), `Primary derivative should be WebP, received ${image.url}`);
    const delivered = await fetch(image.url);
    ensure(delivered.status === 200, `CDN image fetch returned ${delivered.status}`);
    ensure(
      (delivered.headers.get("content-type") ?? "").includes("image/webp"),
      "Delivered image has wrong content type",
    );

    const storefront = await admin.get<ProductDetailResponse>(`/api/products/${slug}`);
    ensure(storefront.status === 200, `Storefront detail returned ${storefront.status}`);
    ensure(storefront.body.product.image === image.url, "Storefront did not pick up processed image");
  });

  await step("guest cart merges into new account on registration", async () => {
    const guest = new Client();
    const emptyCart = await guest.get<CartResponse>("/api/cart");
    ensure(emptyCart.status === 200 && emptyCart.body.cart.items.length === 0, "Guest cart should start empty");
    ensure(Boolean(guest.cookie("sg_cart")), "Guest cart cookie was not issued");
    const added = await guest.post<CartResponse>("/api/cart/items", { variantId, quantity: 2 });
    ensure(added.status === 201, `Guest add-to-cart returned ${added.status}`);
    ensure(added.body.cart.itemCount === 2, "Guest cart should contain two units");

    const registered = await guest.post<LoginResponse>("/api/auth/register", {
      name: "E2E Buyer",
      email: `${suffix}@shopgrade.local`,
      password: DEMO_PASSWORD,
    });
    ensure(registered.status === 201, `Register returned ${registered.status}: ${JSON.stringify(registered.body)}`);
    ensure(registered.body.mergedCart === true, "Guest cart was not merged on registration");
    ensure(registered.body.user.role === "CUSTOMER", "New account should be a CUSTOMER");
    ensure(!guest.cookie("sg_cart"), "Guest cart cookie should be cleared after merge");
    ensure(Boolean(guest.cookie("sg_access")) && Boolean(guest.cookie("sg_refresh")), "Auth cookies missing after register");

    buyer.cookies = new Map(guest.cookies);
    const cart = await buyer.get<CartResponse>("/api/cart");
    ensure(cart.status === 200 && cart.body.cart.items.length === 1, "Merged cart should hold one line");
    ensure(cart.body.cart.itemCount === 2, "Merged cart quantity should be two");
    ensure(cart.body.cart.subtotalMinor === 259900, `Subtotal mismatch: ${cart.body.cart.subtotalMinor}`);
    ensure(cart.body.cart.shippingMinor === 0, "Free shipping should apply above threshold");
    ensure(cart.body.cart.taxMinor === 46782, `Tax mismatch: ${cart.body.cart.taxMinor}`);
    ensure(cart.body.cart.totalMinor === 306682, `Total mismatch: ${cart.body.cart.totalMinor}`);
  });

  await step("refresh token rotation and reuse detection", async () => {
    const oldRefresh = buyer.cookie("sg_refresh");
    ensure(Boolean(oldRefresh), "Refresh cookie missing before rotation");
    const rotated = await buyer.post<{ user: UserPayload }>("/api/auth/refresh");
    ensure(rotated.status === 200, `Refresh returned ${rotated.status}`);
    const newRefresh = buyer.cookie("sg_refresh");
    ensure(Boolean(newRefresh) && newRefresh !== oldRefresh, "Refresh token was not rotated");
    const survivingSession = buyer.clone();

    const attacker = buyer.clone();
    attacker.setCookie("sg_refresh", oldRefresh!);
    const reused = await attacker.post("/api/auth/refresh");
    ensure(reused.status === 401, `Old refresh token should be rejected, got ${reused.status}`);

    const afterBreach = await buyer.post("/api/auth/refresh");
    ensure(afterBreach.status === 401, `Token family should be revoked after reuse, got ${afterBreach.status}`);
    ensure(!buyer.cookie("sg_refresh"), "Revoked refresh cookie should be cleared");

    const refreshedAgain = await attacker.post("/api/auth/refresh");
    ensure(refreshedAgain.status === 401, "Attacker must not be able to refresh again");
    const me = await survivingSession.get<{ user: UserPayload }>("/api/auth/me");
    ensure(me.status === 200 && me.body.user.email === `${suffix}@shopgrade.local`, "Access token should remain valid until expiry");
    buyer.cookies = new Map(survivingSession.cookies);
  });

  await step("idempotent checkout with Stripe session and atomic reservation", async () => {
    const address = shippingAddress();
    const idempotencyKey = `${suffix}-checkout-0001`;
    const body = { shippingAddress: address, notes: "Leave at reception" };
    const first = await buyer.post<CheckoutResponse>("/api/checkout", body, {
      "idempotency-key": idempotencyKey,
    });
    ensure(first.status === 201, `Checkout returned ${first.status}: ${JSON.stringify(first.body)}`);
    ensure(first.body.checkoutUrl.startsWith("https://checkout.stripe.com/"), "Stripe checkout URL missing");
    ensure(first.body.totalMinor === 306682, `Checkout total mismatch: ${first.body.totalMinor}`);
    orderId = first.body.orderId;
    orderNumber = first.body.orderNumber;
    totalMinor = first.body.totalMinor;

    const replay = await buyer.post<CheckoutResponse>("/api/checkout", body, {
      "idempotency-key": idempotencyKey,
    });
    ensure(replay.status === 201 && replay.body.orderId === orderId, "Idempotent replay created a different order");

    const mismatch = await buyer.post<{ error?: { message?: string } }>(
      "/api/checkout",
      { ...body, notes: "Changed request" },
      { "idempotency-key": idempotencyKey },
    );
    ensure(mismatch.status === 409, `Changed payload with same key should return 409, got ${mismatch.status}`);

    const product = await getAdminProduct(admin, productId);
    ensure(product.variants[0]!.reserved === 2, `Expected 2 reserved units, got ${product.variants[0]!.reserved}`);
    ensure(product.variants[0]!.stock === 5, "Physical stock must stay unchanged while reserved");

    const cart = await buyer.get<CartResponse>("/api/cart");
    ensure(cart.status === 200 && cart.body.cart.items.length === 0, "Cart should be converted after checkout");
    const orders = await buyer.get<OrdersResponse>("/api/orders");
    ensure(orders.status === 200, `Orders list returned ${orders.status}`);
    const order = orders.body.orders.find((item) => item.id === orderId);
    ensure(order?.status === "PAYMENT_PENDING", `Expected PAYMENT_PENDING order, got ${order?.status}`);
    ensure(order?.totalMinor === totalMinor, "Order total mismatch");
  });

  await step("signed Stripe webhook marks order paid and is idempotent", async () => {
    const paidEvent = {
      id: `evt_${suffix}_paid`,
      object: "event",
      api_version: "2025-02-24.acacia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      pending_webhooks: 1,
      request: { id: null, idempotency_key: null },
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_test_${suffix}`,
          object: "checkout.session",
          payment_status: "paid",
          payment_intent: `pi_${suffix}`,
          amount_total: totalMinor,
          currency: "inr",
          client_reference_id: orderId,
          metadata: { orderId, orderNumber },
        },
      },
    };
    const delivered = await sendWebhook(paidEvent);
    ensure(delivered.status === 200, `Webhook returned ${delivered.status}: ${JSON.stringify(delivered.body)}`);
    ensure(delivered.body.result === "paid" && delivered.body.duplicate === false, "Webhook did not mark order paid");

    const duplicate = await sendWebhook(paidEvent);
    ensure(duplicate.status === 200 && duplicate.body.duplicate === true, "Duplicate webhook was not deduplicated");

    const product = await getAdminProduct(admin, productId);
    ensure(product.variants[0]!.reserved === 0, "Reservation should be consumed after payment");
    ensure(product.variants[0]!.stock === 3, `Stock should drop from 5 to 3 after payment, got ${product.variants[0]!.stock}`);

    const orders = await admin.get<OrdersResponse>("/api/admin/orders?limit=20");
    ensure(orders.status === 200, `Admin orders returned ${orders.status}`);
    const order = orders.body.orders.find((item) => item.id === orderId);
    ensure(order?.status === "PAID", `Expected PAID order, got ${order?.status}`);
    ensure(order?.paymentStatus === "SUCCEEDED", `Expected SUCCEEDED payment, got ${order?.paymentStatus}`);

    const badSignature = await fetch(`${BASE_URL}/api/payments/webhook/stripe`, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
      body: JSON.stringify(paidEvent),
    });
    ensure(badSignature.status === 400, `Invalid signature should return 400, got ${badSignature.status}`);
  });

  await step("RBAC, CSRF and admin fulfilment lifecycle", async () => {
    const sellerLogin = await seller.post<LoginResponse>("/api/auth/login", {
      email: SELLER_EMAIL,
      password: DEMO_PASSWORD,
    });
    ensure(sellerLogin.status === 200 && sellerLogin.body.user.role === "SELLER", "Seller login failed");
    const sellerUpdate = await seller.patch<{ error?: { code?: string } }>(
      `/api/admin/orders/${orderId}/status`,
      { status: "PROCESSING" },
    );
    ensure(sellerUpdate.status === 403, `Seller must not update orders, got ${sellerUpdate.status}`);
    const sellerProduct = await seller.get(`/api/admin/products/${productId}`);
    ensure(sellerProduct.status === 404, `Seller must not read another actor's product, got ${sellerProduct.status}`);
    const sellerList = await seller.get<{ products: { id: string }[] }>("/api/admin/products?limit=100");
    ensure(sellerList.status === 200 && !sellerList.body.products.some((item) => item.id === productId), "Seller product scope leaked");

    const buyerUpdate = await buyer.patch(`/api/admin/orders/${orderId}/status`, { status: "PROCESSING" });
    ensure(buyerUpdate.status === 403, `Customer must not update orders, got ${buyerUpdate.status}`);
    const buyerMetrics = await buyer.get("/api/admin/metrics");
    ensure(buyerMetrics.status === 403, `Customer must not read admin metrics, got ${buyerMetrics.status}`);
    const anonymousOrders = await new Client().get("/api/admin/orders");
    ensure(anonymousOrders.status === 401, `Anonymous admin access should be 401, got ${anonymousOrders.status}`);

    const crossSite = await admin.patch<{ error?: { code?: string } }>(
      `/api/admin/products/${productId}`,
      { name: "CSRF changed name" },
      { origin: "https://evil.example" },
    );
    ensure(crossSite.status === 403, `Cross-origin mutation should be 403, got ${crossSite.status}`);

    for (const status of ["PROCESSING", "SHIPPED", "DELIVERED"]) {
      const updated = await admin.patch<{ order: { status: string } }>(
        `/api/admin/orders/${orderId}/status`,
        { status },
      );
      ensure(updated.status === 200 && updated.body.order.status === status, `Transition to ${status} failed`);
    }
    const backwards = await admin.patch<{ error?: { message?: string } }>(
      `/api/admin/orders/${orderId}/status`,
      { status: "PROCESSING" },
    );
    ensure(backwards.status === 409, `Backwards transition should be 409, got ${backwards.status}`);

    const metrics = await admin.get<{ metrics: Record<string, unknown> }>("/api/admin/metrics");
    ensure(metrics.status === 200 && Boolean(metrics.body.metrics), "Admin metrics failed");
  });

  await step("refund webhook restocks exactly once and is idempotent", async () => {
    const refundEvent = (eventId: string) => ({
      id: eventId,
      object: "event",
      api_version: "2025-02-24.acacia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      pending_webhooks: 1,
      request: { id: null, idempotency_key: null },
      type: "charge.refunded",
      data: {
        object: {
          id: `ch_${suffix}`,
          object: "charge",
          amount: totalMinor,
          amount_refunded: totalMinor,
          refunded: true,
          payment_intent: `pi_${suffix}`,
          metadata: { orderId, orderNumber },
        },
      },
    });
    const refunded = await sendWebhook(refundEvent(`evt_${suffix}_refund_1`));
    ensure(refunded.status === 200, `Refund webhook returned ${refunded.status}: ${JSON.stringify(refunded.body)}`);
    ensure(refunded.body.result === "refunded", `Expected refunded, got ${refunded.body.result}`);
    const replay = await sendWebhook(refundEvent(`evt_${suffix}_refund_2`));
    ensure(replay.status === 200 && replay.body.result === "already_refunded", `Expected already_refunded, got ${replay.body.result}`);

    const product = await getAdminProduct(admin, productId);
    ensure(product.variants[0]!.stock === 5, `Refund should restore stock once to 5, got ${product.variants[0]!.stock}`);
    ensure(product.variants[0]!.reserved === 0, "Reserved units should remain zero after refund");

    const orders = await admin.get<OrdersResponse>("/api/admin/orders?limit=20");
    const order = orders.body.orders.find((item) => item.id === orderId);
    ensure(order?.status === "REFUNDED", `Expected REFUNDED order, got ${order?.status}`);
    ensure(order?.paymentStatus === "REFUNDED", `Expected REFUNDED payment, got ${order?.paymentStatus}`);

    const customerOrders = await buyer.get<OrdersResponse>("/api/orders");
    const customerOrder = customerOrders.body.orders.find((item) => item.id === orderId);
    ensure(customerOrder?.status === "REFUNDED", "Customer order history did not reflect refund");
  });

  await step("concurrent checkouts never oversell the last unit", async () => {
    const categories = await admin.get<{ categories: { id: string }[] }>("/api/admin/categories");
    ensure(categories.status === 200 && categories.body.categories.length > 0, "No categories returned");
    const created = await admin.post<{ product: AdminProduct }>("/api/admin/products", {
      name: `E2E Last Unit ${suffix}`,
      slug: `e2e-last-unit-${suffix}`,
      description: "A single-unit product used to verify contention safety under concurrent checkout.",
      brand: "ShopGrade Labs",
      categoryId: categories.body.categories[0]!.id,
      status: "ACTIVE",
      catalogSource: "SUPPLIER",
      tags: ["e2e", "race"],
      price: 499,
      stock: 1,
      sku: `SG-LAST-${suffix.toUpperCase()}`.slice(0, 40),
    });
    ensure(created.status === 201, `Exclusive product create returned ${created.status}`);
    const exclusiveId = created.body.product.id;
    exclusiveProductId = exclusiveId;
    const exclusiveVariantId = created.body.product.variants[0]!.id;

    const buyerTwo = new Client();
    const secondRegister = await buyerTwo.post<LoginResponse>("/api/auth/register", {
      name: "E2E Buyer Two",
      email: `${suffix}b@shopgrade.local`,
      password: DEMO_PASSWORD,
    });
    ensure(secondRegister.status === 201, `Second buyer registration returned ${secondRegister.status}`);

    const addOne = await buyer.post<CartResponse>("/api/cart/items", { variantId: exclusiveVariantId, quantity: 1 });
    ensure(addOne.status === 201 && addOne.body.cart.itemCount === 1, `Buyer one cart add returned ${addOne.status}`);
    const addTwo = await buyerTwo.post<CartResponse>("/api/cart/items", { variantId: exclusiveVariantId, quantity: 1 });
    ensure(addTwo.status === 201 && addTwo.body.cart.itemCount === 1, `Buyer two cart add returned ${addTwo.status}`);

    const body = { shippingAddress: shippingAddress() };
    const [first, second] = await Promise.all([
      buyer.post<CheckoutResponse | { error?: { code?: string } }>("/api/checkout", body, {
        "idempotency-key": `${suffix}-race-a-0001`,
      }),
      buyerTwo.post<CheckoutResponse | { error?: { code?: string } }>("/api/checkout", body, {
        "idempotency-key": `${suffix}-race-b-0001`,
      }),
    ]);
    const statuses = [first.status, second.status].sort((left, right) => left - right);
    ensure(
      statuses[0] === 201 && statuses[1] === 409,
      `Expected exactly one 201 and one 409 under contention, got ${first.status} and ${second.status}`,
    );
    const winner = (first.status === 201 ? first.body : second.body) as CheckoutResponse;
    const afterRace = await getAdminProduct(admin, exclusiveId);
    ensure(
      afterRace.variants[0]!.stock === 1 && afterRace.variants[0]!.reserved === 1,
      `Expected stock=1 reserved=1 after race, got stock=${afterRace.variants[0]!.stock} reserved=${afterRace.variants[0]!.reserved}`,
    );

    const expired = await sendWebhook({
      id: `evt_${suffix}_expired`,
      object: "event",
      api_version: "2025-02-24.acacia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      pending_webhooks: 1,
      request: { id: null, idempotency_key: null },
      type: "checkout.session.expired",
      data: {
        object: {
          id: `cs_test_${suffix}_expired`,
          object: "checkout.session",
          payment_status: "unpaid",
          metadata: { orderId: winner.orderId },
        },
      },
    });
    ensure(expired.status === 200 && expired.body.result === "cancelled", `Expired-session webhook returned ${expired.body.result}`);
    const afterExpiry = await getAdminProduct(admin, exclusiveId);
    ensure(
      afterExpiry.variants[0]!.stock === 1 && afterExpiry.variants[0]!.reserved === 0,
      `Expected stock=1 reserved=0 after expiry, got stock=${afterExpiry.variants[0]!.stock} reserved=${afterExpiry.variants[0]!.reserved}`,
    );
    const orders = await admin.get<OrdersResponse>("/api/admin/orders?limit=50");
    const cancelled = orders.body.orders.find((item) => item.id === winner.orderId);
    ensure(cancelled?.status === "CANCELLED", `Expired checkout should be CANCELLED, got ${cancelled?.status}`);
  });

  await step("logout clears cookies and revokes session", async () => {
    const loggedOut = await buyer.post<{ loggedOut: boolean }>("/api/auth/logout");
    ensure(loggedOut.status === 200 && loggedOut.body.loggedOut, "Logout failed");
    ensure(!buyer.cookie("sg_access") && !buyer.cookie("sg_refresh"), "Auth cookies were not cleared");
    const me = await buyer.get("/api/auth/me");
    ensure(me.status === 401, `Logged-out /me should return 401, got ${me.status}`);
    const orders = await buyer.get("/api/orders");
    ensure(orders.status === 401, `Logged-out orders should return 401, got ${orders.status}`);
  });

  await step("e2e fixtures are archived after verification", async () => {
    // Orders reference the created products, so archive them instead of deleting.
    // Keeps the seeded 2,000-product demo catalog count stable across e2e runs.
    for (const id of [productId, exclusiveProductId]) {
      if (!id) continue;
      const archived = await admin.patch<{ product: AdminProduct }>(`/api/admin/products/${id}`, {
        status: "ARCHIVED",
      });
      ensure(archived.status === 200, `Archiving e2e product ${id} returned ${archived.status}`);
      ensure(archived.body.product.status === "ARCHIVED", "E2E product was not archived");
    }
  });
}

main()
  .catch(() => {
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = results.filter((result) => !result.ok);
    console.log(`\n${results.length - failed.length}/${results.length} end-to-end checks passed.`);
  });
