import Stripe from "stripe";
import { ApiError, serviceUnavailable } from "@/lib/errors";
import { getEnv } from "@/lib/env";

let stripeClient: Stripe | null = null;

export function getStripe(): Stripe {
  const env = getEnv();
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) {
    throw serviceUnavailable("Payments are not configured");
  }
  if (!stripeClient) {
    const api = env.STRIPE_API_BASE ? new URL(env.STRIPE_API_BASE) : null;
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY, {
      maxNetworkRetries: 2,
      timeout: 10_000,
      telemetry: false,
      typescript: true,
      ...(api
        ? {
            host: api.hostname,
            port: api.port || (api.protocol === "https:" ? 443 : 80),
            protocol: api.protocol === "https:" ? "https" : "http",
          }
        : {}),
    });
  }
  return stripeClient;
}

export interface StripeCheckoutLine {
  name: string;
  unitAmountMinor: number;
  quantity: number;
  productId: string;
  variantId: string;
}

export interface StripeCheckoutInput {
  orderId: string;
  orderNumber: string;
  userId?: string | null;
  email: string;
  currency: string;
  lines: StripeCheckoutLine[];
  shippingMinor: number;
  taxMinor: number;
  expiresAt: Date;
  successUrl: string;
  cancelUrl: string;
}

export async function createStripeCheckoutSession(
  input: StripeCheckoutInput,
): Promise<{ id: string; url: string }> {
  const stripe = getStripe();
  const currency = input.currency.toLowerCase();
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = input.lines.map(
    (line) => ({
      quantity: line.quantity,
      price_data: {
        currency,
        unit_amount: line.unitAmountMinor,
        product_data: {
          name: line.name,
          metadata: {
            productId: line.productId,
            variantId: line.variantId,
          },
        },
      },
    }),
  );
  if (input.taxMinor > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency,
        unit_amount: input.taxMinor,
        product_data: { name: "Estimated tax (demo rate)" },
      },
    });
  }
  if (input.shippingMinor > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency,
        unit_amount: input.shippingMinor,
        product_data: { name: "Delivery" },
      },
    });
  }

  const metadata: Record<string, string> = {
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    ...(input.userId ? { userId: input.userId } : {}),
  };

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      line_items: lineItems,
      customer_email: input.email,
      client_reference_id: input.orderId,
      metadata,
      payment_intent_data: { metadata },
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      expires_at: Math.floor(input.expiresAt.getTime() / 1000),
    },
    { idempotencyKey: `checkout-${input.orderId}` },
  );

  if (!session.url) {
    throw new Error("Stripe Checkout session did not include a URL");
  }
  return { id: session.id, url: session.url };
}

export function verifyStripeWebhook(
  rawBody: string,
  signature: string | null,
): Stripe.Event {
  const env = getEnv();
  if (!env.STRIPE_WEBHOOK_SECRET) {
    throw serviceUnavailable("Stripe webhooks are not configured");
  }
  if (!signature) {
    throw new ApiError(400, "INVALID_SIGNATURE", "Missing Stripe signature");
  }
  try {
    const stripe = new Stripe(env.STRIPE_SECRET_KEY ?? "sk_test_signature_only", {
      telemetry: false,
      typescript: true,
    });
    return stripe.webhooks.constructEvent(
      rawBody,
      signature,
      env.STRIPE_WEBHOOK_SECRET,
      300,
    );
  } catch (error) {
    throw new ApiError(400, "INVALID_SIGNATURE", "Invalid Stripe webhook signature", {
      cause: error,
    });
  }
}

export async function refundStripePaymentIntent(
  paymentIntentId: string,
  idempotencyKey: string,
): Promise<{ id: string; status: string | null }> {
  const refund = await getStripe().refunds.create(
    {
      payment_intent: paymentIntentId,
      reason: "requested_by_customer",
      metadata: { source: "shopgrade-auto-refund", idempotencyKey },
    },
    { idempotencyKey },
  );
  return { id: refund.id, status: refund.status ?? null };
}
