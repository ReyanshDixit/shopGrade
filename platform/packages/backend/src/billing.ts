import { createHmac, timingSafeEqual } from "node:crypto";
import type { BillingConfig } from "./config";
import type { PlanId } from "./plans";
import type { Workspace } from "./repository";

export class BillingError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "BillingError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CheckoutResult {
  url: string;
  provider: "mock" | "stripe";
  plan: PlanId;
  mode: "mock" | "subscription";
}

export type BillingEvent =
  | {
      type: "checkout.completed";
      /** Provider event id (`evt_...` for Stripe) used for idempotency; null when absent. */
      eventId: string | null;
      workspaceId: string | null;
      customerId: string | null;
      subscriptionId: string | null;
      plan: PlanId | null;
    }
  | {
      type: "subscription.changed";
      eventId: string | null;
      workspaceId: string | null;
      customerId: string | null;
      subscriptionId: string | null;
      plan: PlanId;
      active: boolean;
      status: string;
    }
  | { type: "ignored"; eventType: string; eventId?: string | null };

export interface BillingProvider {
  readonly name: "mock" | "stripe";
  createCheckout(input: { workspace: Workspace; plan: PlanId; successUrl: string; cancelUrl: string }): Promise<CheckoutResult>;
  createPortal(workspace: Workspace): Promise<{ url: string }>;
  verifyWebhook(rawBody: string, signatureHeader: string | undefined, now?: number): BillingEvent;
}

function appBaseUrl(successUrl: string): string {
  try {
    const parsed = new URL(successUrl);
    return `${parsed.protocol}//${parsed.host}/app`;
  } catch {
    return "http://localhost:5173/app";
  }
}

export class MockBillingProvider implements BillingProvider {
  readonly name = "mock" as const;
  private readonly successUrl: string;

  constructor(successUrl: string) {
    this.successUrl = successUrl;
  }

  async createCheckout(input: { workspace: Workspace; plan: PlanId }): Promise<CheckoutResult> {
    if (input.plan !== "pro" && input.plan !== "agency") {
      throw new BillingError(400, "INVALID_PLAN", "Choose the Pro or Agency plan.");
    }
    const base = appBaseUrl(this.successUrl);
    const params = new URLSearchParams({ billing: "mock", plan: input.plan, workspace: input.workspace.id });
    return {
      url: `${base}?${params.toString()}`,
      provider: "mock",
      plan: input.plan,
      mode: "mock",
    };
  }

  async createPortal(workspace: Workspace): Promise<{ url: string }> {
    return { url: `${appBaseUrl(this.successUrl)}?billing=portal-mock&workspace=${encodeURIComponent(workspace.id)}` };
  }

  verifyWebhook(): BillingEvent {
    return { type: "ignored", eventType: "mock" };
  }
}

interface StripeCheckoutSession {
  id?: string;
  url?: string;
}

interface StripeEventObject {
  id?: string;
  client_reference_id?: string;
  customer?: string;
  subscription?: string;
  status?: string;
  metadata?: Record<string, string>;
  items?: { data?: Array<{ price?: { id?: string } }> };
}

export function signStripeWebhook(payload: string, secret: string, timestamp: number): string {
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

export interface StripeBillingOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export class StripeBillingProvider implements BillingProvider {
  readonly name = "stripe" as const;
  private readonly config: BillingConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(config: BillingConfig, options: StripeBillingOptions = {}) {
    this.config = config;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.now = options.now ?? (() => Date.now());
  }

  private assertConfigured(): void {
    if (!this.config.stripeSecretKey) {
      throw new BillingError(503, "BILLING_NOT_CONFIGURED", "Stripe is not configured. Set STRIPE_SECRET_KEY or use BILLING_PROVIDER=mock.");
    }
  }

  private priceFor(plan: PlanId): string | null {
    if (plan === "pro") return this.config.pricePro || null;
    if (plan === "agency") return this.config.priceAgency || null;
    return null;
  }

  private planForPrice(priceId: string | null | undefined): PlanId | null {
    if (!priceId) return null;
    if (priceId === this.config.priceAgency) return "agency";
    if (priceId === this.config.pricePro) return "pro";
    return null;
  }

  private async postForm(path: string, params: URLSearchParams): Promise<unknown> {
    this.assertConfigured();
    let response: Response;
    try {
      response = await this.fetchImpl(`https://api.stripe.com/v1${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.stripeSecretKey}`,
          "content-type": "application/x-www-form-urlencoded",
          "idempotency-key": `shopgrade-${this.now()}-${Math.random().toString(36).slice(2, 10)}`,
        },
        body: params.toString(),
      });
    } catch (error) {
      throw new BillingError(502, "STRIPE_UNREACHABLE", `Stripe could not be reached: ${error instanceof Error ? error.message : String(error)}`);
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message =
        data && typeof data === "object" && "error" in data
          ? String((data as { error: { message?: unknown } }).error?.message ?? `HTTP ${response.status}`)
          : `HTTP ${response.status}`;
      throw new BillingError(502, "STRIPE_ERROR", `Stripe request failed: ${message}`);
    }
    return data;
  }

  async createCheckout(input: { workspace: Workspace; plan: PlanId; successUrl: string; cancelUrl: string }): Promise<CheckoutResult> {
    const price = this.priceFor(input.plan);
    if (!price) {
      throw new BillingError(400, "INVALID_PLAN", "Choose the Pro or Agency plan with a configured Stripe price.");
    }
    const params = new URLSearchParams();
    params.set("mode", "subscription");
    params.set("line_items[0][price]", price);
    params.set("line_items[0][quantity]", "1");
    const successUrl = new URL(input.successUrl);
    successUrl.searchParams.set("session_id", "{CHECKOUT_SESSION_ID}");
    params.set("success_url", successUrl.toString());
    params.set("cancel_url", input.cancelUrl);
    params.set("client_reference_id", input.workspace.id);
    params.set("metadata[workspace_id]", input.workspace.id);
    params.set("metadata[plan]", input.plan);
    params.set("subscription_data[metadata][workspace_id]", input.workspace.id);
    params.set("subscription_data[metadata][plan]", input.plan);
    if (input.workspace.billingCustomerId) params.set("customer", input.workspace.billingCustomerId);
    params.set("allow_promotion_codes", "true");
    const session = (await this.postForm("/checkout/sessions", params)) as StripeCheckoutSession;
    if (!session?.url) throw new BillingError(502, "STRIPE_ERROR", "Stripe did not return a checkout URL.");
    return { url: session.url, provider: "stripe", plan: input.plan, mode: "subscription" };
  }

  async createPortal(workspace: Workspace): Promise<{ url: string }> {
    if (!workspace.billingCustomerId) {
      throw new BillingError(400, "NO_CUSTOMER", "This workspace has no Stripe customer yet. Start a subscription first.");
    }
    const params = new URLSearchParams();
    params.set("customer", workspace.billingCustomerId);
    params.set("return_url", this.config.successUrl);
    const session = (await this.postForm("/billing_portal/sessions", params)) as StripeCheckoutSession;
    if (!session?.url) throw new BillingError(502, "STRIPE_ERROR", "Stripe did not return a portal URL.");
    return { url: session.url };
  }

  verifyWebhook(rawBody: string, signatureHeader: string | undefined, now: number = this.now()): BillingEvent {
    if (!this.config.stripeWebhookSecret) {
      throw new BillingError(503, "BILLING_NOT_CONFIGURED", "STRIPE_WEBHOOK_SECRET is not configured.");
    }
    if (!signatureHeader) throw new BillingError(400, "INVALID_SIGNATURE", "Missing Stripe-Signature header.");
    let timestamp: number | null = null;
    const signatures: string[] = [];
    for (const part of signatureHeader.split(",")) {
      const [key, value] = part.split("=", 2).map((item) => item.trim());
      if (key === "t" && value) timestamp = Number.parseInt(value, 10);
      if (key === "v1" && value) signatures.push(value);
    }
    if (timestamp === null || !Number.isFinite(timestamp) || signatures.length === 0) {
      throw new BillingError(400, "INVALID_SIGNATURE", "Malformed Stripe-Signature header.");
    }
    if (Math.abs(Math.floor(now / 1000) - timestamp) > 300) {
      throw new BillingError(400, "SIGNATURE_EXPIRED", "Stripe webhook timestamp is outside the 5 minute tolerance.");
    }
    const expected = createHmac("sha256", this.config.stripeWebhookSecret).update(`${timestamp}.${rawBody}`).digest();
    const valid = signatures.some((candidate) => {
      if (!/^[0-9a-f]{64}$/i.test(candidate)) return false;
      const provided = Buffer.from(candidate, "hex");
      return provided.length === expected.length && timingSafeEqual(provided, expected);
    });
    if (!valid) throw new BillingError(400, "INVALID_SIGNATURE", "Stripe webhook signature verification failed.");

    let event: { id?: string; type?: string; data?: { object?: StripeEventObject } };
    try {
      event = JSON.parse(rawBody) as { id?: string; type?: string; data?: { object?: StripeEventObject } };
    } catch {
      throw new BillingError(400, "INVALID_PAYLOAD", "Stripe webhook payload is not valid JSON.");
    }
    const type = event.type ?? "";
    const eventId = typeof event.id === "string" && event.id.trim().length > 0 ? event.id.trim() : null;
    const object = event.data?.object ?? {};
    if (type === "checkout.session.completed") {
      const metaPlan = object.metadata?.plan === "agency" ? "agency" : object.metadata?.plan === "pro" ? "pro" : null;
      return {
        type: "checkout.completed",
        eventId,
        workspaceId: object.client_reference_id ?? object.metadata?.workspace_id ?? null,
        customerId: object.customer ?? null,
        subscriptionId: object.subscription ?? null,
        plan: metaPlan,
      };
    }
    if (type === "customer.subscription.updated" || type === "customer.subscription.deleted") {
      const priceId = object.items?.data?.[0]?.price?.id ?? null;
      const metaPlan = object.metadata?.plan === "agency" ? "agency" : object.metadata?.plan === "pro" ? "pro" : null;
      const plan: PlanId = this.planForPrice(priceId) ?? metaPlan ?? "pro";
      const status = object.status ?? (type === "customer.subscription.deleted" ? "canceled" : "unknown");
      const active = type !== "customer.subscription.deleted" && (status === "active" || status === "trialing");
      return {
        type: "subscription.changed",
        eventId,
        workspaceId: object.metadata?.workspace_id ?? null,
        customerId: object.customer ?? null,
        subscriptionId: object.id ?? null,
        plan,
        active,
        status,
      };
    }
    return { type: "ignored", eventType: type };
  }
}

export function createBillingProvider(config: BillingConfig, options: StripeBillingOptions = {}): BillingProvider {
  if (config.provider === "stripe") return new StripeBillingProvider(config, options);
  return new MockBillingProvider(config.successUrl);
}
