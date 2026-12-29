import { Prisma } from "@prisma/client";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import {
  handleFullRefund,
  markOrderPaid,
} from "@/lib/services/order-service";
import { refundStripePaymentIntent } from "@/lib/payments/stripe";
import { writeAuditLog } from "@/lib/services/audit-service";
import { cancelUnpaidOrder } from "@/lib/services/inventory-service";

export type StripeEventClassification =
  | {
      kind: "payment_succeeded";
      orderId: string;
      sessionId: string | null;
      paymentIntentId: string | null;
      amountMinor: number | null;
      currency: string | null;
    }
  | { kind: "session_expired"; orderId: string; sessionId: string | null }
  | { kind: "payment_failed"; orderId: string | null; paymentIntentId: string | null; reason: string }
  | { kind: "charge_refunded"; orderId: string | null; paymentIntentId: string | null; fullRefund: boolean }
  | { kind: "ignored" };

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export function classifyStripeEvent(event: Stripe.Event): StripeEventClassification {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const orderId = session.metadata?.orderId ?? session.client_reference_id ?? null;
      if (!orderId) return { kind: "ignored" };
      if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
        return { kind: "ignored" };
      }
      return {
        kind: "payment_succeeded",
        orderId,
        sessionId: session.id,
        paymentIntentId: idOf(session.payment_intent),
        amountMinor: session.amount_total ?? null,
        currency: session.currency ?? null,
      };
    }
    case "payment_intent.succeeded": {
      const intent = event.data.object as Stripe.PaymentIntent;
      const orderId = intent.metadata?.orderId ?? null;
      if (!orderId) return { kind: "ignored" };
      return {
        kind: "payment_succeeded",
        orderId,
        sessionId: null,
        paymentIntentId: intent.id,
        amountMinor: intent.amount_received ?? null,
        currency: intent.currency ?? null,
      };
    }
    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      const orderId = session.metadata?.orderId ?? session.client_reference_id ?? null;
      if (!orderId) return { kind: "ignored" };
      return { kind: "session_expired", orderId, sessionId: session.id };
    }
    case "payment_intent.payment_failed": {
      const intent = event.data.object as Stripe.PaymentIntent;
      return {
        kind: "payment_failed",
        orderId: intent.metadata?.orderId ?? null,
        paymentIntentId: intent.id,
        reason:
          intent.last_payment_error?.message ??
          intent.last_payment_error?.code ??
          "payment_failed",
      };
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const orderId = charge.metadata?.orderId ?? null;
      return {
        kind: "charge_refunded",
        orderId,
        paymentIntentId: idOf(charge.payment_intent),
        fullRefund: charge.refunded === true || charge.amount_refunded >= charge.amount,
      };
    }
    default:
      return { kind: "ignored" };
  }
}

type ClaimOutcome =
  | { claimed: true }
  | { claimed: false; reason: "processed" | "in_flight" };

async function claimWebhookEvent(event: Stripe.Event): Promise<ClaimOutcome> {
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 2 * 60 * 1000);
  try {
    await db().webhookEvent.create({
      data: {
        provider: "stripe",
        eventId: event.id,
        type: event.type,
        status: "PROCESSING",
        payload: JSON.parse(JSON.stringify(event)) as Prisma.InputJsonValue,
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
    where: { provider_eventId: { provider: "stripe", eventId: event.id } },
    select: { status: true },
  });
  if (!existing) return { claimed: true };
  if (existing.status === "PROCESSED") return { claimed: false, reason: "processed" };

  const reclaimed = await db().webhookEvent.updateMany({
    where: {
      provider: "stripe",
      eventId: event.id,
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
    where: { provider: "stripe", eventId },
    data: { status: "PROCESSED", processedAt: new Date(), error: null },
  });
}

async function markEventFailed(eventId: string, error: unknown): Promise<void> {
  await db().webhookEvent.updateMany({
    where: { provider: "stripe", eventId, status: { not: "PROCESSED" } },
    data: {
      status: "FAILED",
      error: error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
    },
  });
}

async function findOrderByPaymentIntent(
  paymentIntentId: string | null,
): Promise<string | null> {
  if (!paymentIntentId) return null;
  const payment = await db().payment.findUnique({
    where: { providerPaymentIntentId: paymentIntentId },
    select: { orderId: true },
  });
  return payment?.orderId ?? null;
}

export interface WebhookOutcome {
  duplicate: boolean;
  result: string;
}

export async function handleStripeEvent(
  event: Stripe.Event,
): Promise<WebhookOutcome> {
  const claim = await claimWebhookEvent(event);
  if (!claim.claimed) {
    metrics.webhookEvents.inc({ provider: "stripe", type: event.type, result: claim.reason });
    return { duplicate: true, result: claim.reason };
  }

  try {
    const classification = classifyStripeEvent(event);
    let result = "ignored";

    if (classification.kind === "payment_succeeded") {
      const outcome = await markOrderPaid(classification.orderId, {
        amountMinor: classification.amountMinor,
        currency: classification.currency,
        providerSessionId: classification.sessionId,
        providerPaymentIntentId: classification.paymentIntentId,
        rawPayload: JSON.parse(JSON.stringify(event.data.object)) as Prisma.InputJsonValue,
      });
      result = outcome.applied ? "paid" : outcome.reason;

      if (!outcome.applied && outcome.reason === "payment_mismatch") {
        if (classification.paymentIntentId) {
          const refund = await refundStripePaymentIntent(
            classification.paymentIntentId,
            `amount-mismatch-${classification.orderId}-${classification.paymentIntentId}`,
          );
          await writeAuditLog({
            actorRole: "ADMIN",
            action: "payment.amount_mismatch_refund",
            entityType: "Order",
            entityId: classification.orderId,
            metadata: {
              refundId: refund.id,
              refundStatus: refund.status,
              amountMinor: classification.amountMinor,
              currency: classification.currency,
            },
          });
          result = "payment_mismatch_refunded";
        } else {
          logger.error(
            { orderId: classification.orderId, eventId: event.id },
            "payment amount mismatch could not be refunded automatically",
          );
          result = "payment_mismatch_manual_review";
        }
      }

      if (!outcome.applied && outcome.reason === "order_cancelled") {
        if (classification.paymentIntentId) {
          try {
            const refund = await refundStripePaymentIntent(
              classification.paymentIntentId,
              `auto-refund-${classification.orderId}`,
            );
            await writeAuditLog({
              actorRole: "ADMIN",
              action: "payment.auto_refund",
              entityType: "Order",
              entityId: classification.orderId,
              metadata: {
                refundId: refund.id,
                refundStatus: refund.status,
                reason: "payment_received_after_cancellation",
              },
            });
            result = "auto_refunded";
          } catch (refundError) {
            logger.error(
              {
                orderId: classification.orderId,
                paymentIntentId: classification.paymentIntentId,
                err: refundError instanceof Error ? refundError.message : String(refundError),
              },
              "automatic refund failed for cancelled order",
            );
            throw refundError;
          }
        } else {
          result = "cancelled_order_unrefunded";
        }
      }
    } else if (classification.kind === "session_expired") {
      const outcome = await cancelUnpaidOrder(
        classification.orderId,
        "checkout_session_expired",
        "RELEASED",
      );
      result = outcome.cancelled ? "cancelled" : outcome.reason;
    } else if (classification.kind === "payment_failed") {
      const orderId =
        classification.orderId ??
        (await findOrderByPaymentIntent(classification.paymentIntentId));
      if (orderId) {
        await db().$transaction(async (tx) => {
          await tx.payment.updateMany({
            where: { orderId, provider: "stripe" },
            data: {
              status: "FAILED",
              failureReason: classification.reason.slice(0, 500),
              providerPaymentIntentId: classification.paymentIntentId ?? undefined,
              rawPayload: JSON.parse(JSON.stringify(event.data.object)) as Prisma.InputJsonValue,
            },
          });
          await tx.orderEvent.create({
            data: {
              orderId,
              type: "payment.failed",
              message: "Payment attempt failed; customer can retry before reservation expires",
              metadata: { reason: classification.reason.slice(0, 300) },
            },
          });
        });
        result = "payment_failed_recorded";
      }
    } else if (classification.kind === "charge_refunded") {
      const orderId =
        classification.orderId ??
        (await findOrderByPaymentIntent(classification.paymentIntentId));
      if (orderId) {
        if (classification.fullRefund) {
          const outcome = await handleFullRefund(orderId, {
            providerPaymentIntentId: classification.paymentIntentId,
            rawPayload: JSON.parse(JSON.stringify(event.data.object)) as Prisma.InputJsonValue,
          });
          result = outcome.applied ? "refunded" : "already_refunded";
        } else {
          await db().orderEvent.create({
            data: {
              orderId,
              type: "payment.partial_refund",
              message: "Partial refund recorded from Stripe",
            },
          });
          result = "partial_refund_recorded";
        }
      }
    }

    await markEventProcessed(event.id);
    metrics.webhookEvents.inc({ provider: "stripe", type: event.type, result });
    logger.info({ eventId: event.id, type: event.type, result }, "stripe webhook processed");
    return { duplicate: false, result };
  } catch (error) {
    await markEventFailed(event.id, error);
    metrics.webhookEvents.inc({ provider: "stripe", type: event.type, result: "error" });
    throw error;
  }
}

