import { createHmac } from "node:crypto";
import { Prisma } from "@prisma/client";
import { ApiError, badRequest, serviceUnavailable } from "@/lib/errors";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { safeCompare, stableRequestHash } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { markOrderPaid } from "@/lib/services/order-service";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | null = null;

/**
 * Test seam: injects a fake fetch implementation so Razorpay REST calls can
 * be asserted without touching the network. Pass null to restore global fetch.
 */
export function setRazorpayFetch(fetchImpl: FetchLike | null): void {
  fetchOverride = fetchImpl;
}

export function resetRazorpayFetch(): void {
  fetchOverride = null;
}

export interface RazorpayPaymentLinkInput {
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  description: string;
  callbackUrl: string;
  expireBy: Date;
  customer?: {
    name?: string | null;
    email?: string | null;
    contact?: string | null;
  };
  notes?: Record<string, string>;
}

export interface RazorpayPaymentLinkResult {
  id: string;
  shortUrl: string;
  status: string | null;
}

export async function createRazorpayPaymentLink(
  input: RazorpayPaymentLinkInput,
  options?: { fetchImpl?: FetchLike },
): Promise<RazorpayPaymentLinkResult> {
  if (!isRazorpayConfigured()) {
    throw serviceUnavailable("UPI payments are not configured on this deployment");
  }
  const currency = input.currency.toUpperCase();
  if (currency !== "INR") {
    throw badRequest("UPI payments are only available for INR orders");
  }
  const env = getEnv();
  const auth = Buffer.from(
    `${env.RAZORPAY_KEY_ID ?? ""}:${env.RAZORPAY_KEY_SECRET ?? ""}`,
  ).toString("base64");

  const customer: Record<string, string> = {};
  if (input.customer?.name) customer.name = input.customer.name;
  if (input.customer?.email) customer.email = input.customer.email;
  if (input.customer?.contact) customer.contact = input.customer.contact;

  const body: Record<string, unknown> = {
    amount: input.amountMinor,
    currency,
    description: input.description,
    callback_url: input.callbackUrl,
    callback_method: "get",
    expire_by: Math.floor(input.expireBy.getTime() / 1000),
    notes: {
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      ...(input.notes ?? {}),
    },
  };
  if (Object.keys(customer).length > 0) {
    body.customer = customer;
  }

  const fetchImpl = options?.fetchImpl ?? fetchOverride ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${RAZORPAY_API_BASE}/payment_links`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    logger.error(
      {
        orderId: input.orderId,
        err: error instanceof Error ? error.message : String(error),
      },
      "razorpay payment link request failed",
    );
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Could not reach the UPI payment provider. Please try again.");
  }

  if (!response.ok) {
    let detail = "";
    try {
      const payload = (await response.json()) as {
        error?: { description?: string; reason?: string };
      };
      detail = payload?.error?.description ?? payload?.error?.reason ?? "";
    } catch {
      // Ignore non-JSON error bodies from the gateway.
    }
    logger.error(
      { orderId: input.orderId, status: response.status, detail },
      "razorpay payment link creation failed",
    );
    throw new ApiError(
      502,
      "PAYMENT_PROVIDER_ERROR",
      detail
        ? `Could not start UPI payment: ${detail}`
        : "Could not start UPI payment. Please try again.",
    );
  }

  const data = (await response.json()) as {
    id?: string;
    short_url?: string;
    status?: string;
  };
  if (!data?.id || !data.short_url) {
    throw new ApiError(
      502,
      "PAYMENT_PROVIDER_ERROR",
      "UPI payment provider did not return a payment link",
    );
  }
  return { id: data.id, shortUrl: data.short_url, status: data.status ?? null };
}

export function razorpayWebhookSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signature: string | null,
): void {
  const env = getEnv();
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw serviceUnavailable("Razorpay webhooks are not configured on this deployment");
  }
  if (!signature) {
    throw new ApiError(400, "INVALID_SIGNATURE", "Missing Razorpay webhook signature");
  }
  const expected = razorpayWebhookSignature(rawBody, env.RAZORPAY_WEBHOOK_SECRET);
  const provided = signature.trim().toLowerCase();
  if (!safeCompare(expected, provided)) {
    throw new ApiError(400, "INVALID_SIGNATURE", "Invalid Razorpay webhook signature");
  }
}

export interface RazorpayPaymentEntity {
  id?: string;
  entity?: string;
  amount?: number;
  currency?: string;
  status?: string;
  order_id?: string;
  payment_link_id?: string | null;
  notes?: Record<string, unknown> | null;
  error_description?: string | null;
  error_reason?: string | null;
  error_code?: string | null;
  description?: string | null;
  [key: string]: unknown;
}

export interface RazorpayPaymentLinkEntity {
  id?: string;
  entity?: string;
  amount?: number;
  amount_paid?: number;
  currency?: string;
  status?: string;
  notes?: Record<string, unknown> | null;
  short_url?: string;
  [key: string]: unknown;
}

export interface RazorpayWebhookPayload {
  id?: string;
  event?: string;
  created_at?: number;
  payload?: {
    payment?: { entity?: RazorpayPaymentEntity };
    payment_link?: { entity?: RazorpayPaymentLinkEntity };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

function extractOrderId(notes: Record<string, unknown> | null | undefined): string | null {
  if (!notes || typeof notes !== "object") return null;
  const raw = notes.orderId ?? notes.order_id ?? notes.orderID;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export type RazorpayEventClassification =
  | {
      kind: "payment_succeeded";
      orderId: string;
      paymentId: string | null;
      paymentLinkId: string | null;
      amountMinor: number | null;
      currency: string | null;
    }
  | {
      kind: "payment_failed";
      orderId: string | null;
      paymentId: string | null;
      reason: string;
    }
  | { kind: "ignored" };

function asAmount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asCurrency(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim().toLowerCase()
    : null;
}

export function classifyRazorpayEvent(
  payload: RazorpayWebhookPayload,
): RazorpayEventClassification {
  const eventType = typeof payload?.event === "string" ? payload.event : "";
  const payment = payload?.payload?.payment?.entity;
  const paymentLink = payload?.payload?.payment_link?.entity;

  switch (eventType) {
    case "payment.captured": {
      const orderId =
        extractOrderId(payment?.notes) ?? extractOrderId(paymentLink?.notes);
      if (!orderId) return { kind: "ignored" };
      return {
        kind: "payment_succeeded",
        orderId,
        paymentId: payment?.id ?? null,
        paymentLinkId: payment?.payment_link_id ?? paymentLink?.id ?? null,
        amountMinor: asAmount(payment?.amount),
        currency: asCurrency(payment?.currency ?? paymentLink?.currency),
      };
    }
    case "payment_link.paid": {
      const orderId =
        extractOrderId(paymentLink?.notes) ?? extractOrderId(payment?.notes);
      if (!orderId) return { kind: "ignored" };
      const amountMinor =
        asAmount(payment?.amount) ??
        asAmount(paymentLink?.amount_paid) ??
        asAmount(paymentLink?.amount);
      return {
        kind: "payment_succeeded",
        orderId,
        paymentId: payment?.id ?? null,
        paymentLinkId: paymentLink?.id ?? null,
        amountMinor,
        currency: asCurrency(payment?.currency ?? paymentLink?.currency),
      };
    }
    case "payment.failed": {
      const orderId =
        extractOrderId(payment?.notes) ?? extractOrderId(paymentLink?.notes);
      return {
        kind: "payment_failed",
        orderId,
        paymentId: payment?.id ?? null,
        reason:
          payment?.error_description ??
          payment?.error_reason ??
          payment?.error_code ??
          "payment_failed",
      };
    }
    default:
      return { kind: "ignored" };
  }
}

type ClaimOutcome =
  | { claimed: true }
  | { claimed: false; reason: "processed" | "in_flight" };

function toJsonObject(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
}

async function claimWebhookEvent(
  eventId: string,
  type: string,
  payload: RazorpayWebhookPayload,
): Promise<ClaimOutcome> {
  const staleCutoff = new Date(Date.now() - 2 * 60 * 1000);
  try {
    await db().webhookEvent.create({
      data: {
        provider: "razorpay",
        eventId,
        type,
        status: "PROCESSING",
        payload: toJsonObject(payload),
        attempts: 1,
      },
    });
    return { claimed: true };
  } catch (error) {
    const isUnique =
      error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
    if (!isUnique) throw error;
  }

  const existing = await db().webhookEvent.findUnique({
    where: { provider_eventId: { provider: "razorpay", eventId } },
    select: { status: true },
  });
  if (!existing) return { claimed: true };
  if (existing.status === "PROCESSED") return { claimed: false, reason: "processed" };

  const reclaimed = await db().webhookEvent.updateMany({
    where: {
      provider: "razorpay",
      eventId,
      OR: [
        { status: "RECEIVED" },
        { status: "FAILED" },
        { status: "PROCESSING", updatedAt: { lt: staleCutoff } },
      ],
    },
    data: { status: "PROCESSING", attempts: { increment: 1 }, error: null },
  });
  if (reclaimed.count === 1) return { claimed: true };
  return { claimed: false, reason: "in_flight" };
}

async function markEventProcessed(eventId: string): Promise<void> {
  await db().webhookEvent.updateMany({
    where: { provider: "razorpay", eventId },
    data: { status: "PROCESSED", processedAt: new Date(), error: null },
  });
}

async function markEventFailed(eventId: string, error: unknown): Promise<void> {
  await db().webhookEvent.updateMany({
    where: { provider: "razorpay", eventId, status: { not: "PROCESSED" } },
    data: {
      status: "FAILED",
      error: error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
    },
  });
}

export interface RazorpayWebhookOutcome {
  duplicate: boolean;
  result: string;
}

function resolveEventId(
  payload: RazorpayWebhookPayload,
  headerEventId: string | null | undefined,
): string {
  const fromHeader = headerEventId?.trim();
  if (fromHeader) return fromHeader.slice(0, 200);
  if (typeof payload.id === "string" && payload.id.trim()) return payload.id.trim().slice(0, 200);
  return `evt_${stableRequestHash(payload).slice(0, 40)}`;
}

export async function processRazorpayEvent(
  payload: RazorpayWebhookPayload,
  options?: { eventId?: string | null },
): Promise<RazorpayWebhookOutcome> {
  const eventType = typeof payload?.event === "string" ? payload.event : "unknown";
  const eventId = resolveEventId(payload, options?.eventId);
  const claim = await claimWebhookEvent(eventId, eventType, payload);
  if (!claim.claimed) {
    metrics.webhookEvents.inc({ provider: "razorpay", type: eventType, result: claim.reason });
    return { duplicate: true, result: claim.reason };
  }

  try {
    const classification = classifyRazorpayEvent(payload);
    let result = "ignored";

    if (classification.kind === "payment_succeeded") {
      const rawEntity =
        payload.payload?.payment?.entity ?? payload.payload?.payment_link?.entity ?? {};
      const outcome = await markOrderPaid(classification.orderId, {
        provider: "razorpay",
        amountMinor: classification.amountMinor,
        currency: classification.currency,
        providerSessionId: classification.paymentLinkId,
        providerPaymentIntentId: classification.paymentId,
        rawPayload: toJsonObject(rawEntity),
      });
      result = outcome.applied ? "paid" : outcome.reason;
      if (!outcome.applied && outcome.reason !== "already_paid") {
        logger.error(
          {
            orderId: classification.orderId,
            eventId,
            reason: outcome.reason,
            paymentId: classification.paymentId,
          },
          "razorpay payment requires manual review",
        );
      }
    } else if (classification.kind === "payment_failed") {
      if (classification.orderId) {
        const orderId = classification.orderId;
        await db().$transaction(async (tx) => {
          await tx.payment.updateMany({
            where: {
              orderId,
              provider: "razorpay",
              status: { in: ["PENDING", "REQUIRES_ACTION", "PROCESSING"] },
            },
            data: {
              status: "FAILED",
              failureReason: classification.reason.slice(0, 500),
              providerPaymentIntentId: classification.paymentId ?? undefined,
              rawPayload: toJsonObject(payload.payload?.payment?.entity ?? {}),
            },
          });
          await tx.orderEvent.create({
            data: {
              orderId,
              type: "payment.failed",
              message: "UPI payment attempt failed; customer can retry before reservation expires",
              metadata: { provider: "razorpay", reason: classification.reason.slice(0, 300) },
            },
          });
        });
        result = "payment_failed_recorded";
      }
    }

    await markEventProcessed(eventId);
    metrics.webhookEvents.inc({ provider: "razorpay", type: eventType, result });
    logger.info({ eventId, type: eventType, result }, "razorpay webhook processed");
    return { duplicate: false, result };
  } catch (error) {
    await markEventFailed(eventId, error);
    metrics.webhookEvents.inc({ provider: "razorpay", type: eventType, result: "error" });
    throw error;
  }
}

export async function handleRazorpayEvent(
  rawBody: string,
  options: { signature: string | null; eventId?: string | null },
): Promise<RazorpayWebhookOutcome> {
  verifyRazorpayWebhookSignature(rawBody, options.signature);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch (error) {
    throw new ApiError(400, "INVALID_JSON", "Webhook payload must be valid JSON", {
      cause: error,
    });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "INVALID_JSON", "Webhook payload must be a JSON object");
  }
  return processRazorpayEvent(parsed as RazorpayWebhookPayload, {
    eventId: options.eventId,
  });
}
