import type { Job } from "bullmq";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { decimalToMinor } from "@/lib/money";
import {
  getQueue,
  QUEUE_NAMES,
  type EmailTemplate,
  type JobPayloads,
} from "@/lib/queue/client";
import {
  renderOrderEmail,
  sendEmail,
} from "@/lib/email/resend";
import { processProductImage } from "@/lib/services/media-service";
import {
  deleteProductFromSearch,
  syncProductsToSearch,
} from "@/lib/search/meili";
import { claimOutboxBatch } from "@/lib/services/outbox";
import { expireReservations } from "@/lib/services/inventory-service";
import { getEnv } from "@/lib/env";

export async function processEmailJob(
  job: Job<JobPayloads["emails"]>,
): Promise<{ sent: boolean; skipped?: boolean; emailId?: string }> {
  const { template, orderId, to, reason } = job.data;
  const order = await db().order.findUnique({
    where: { id: orderId },
    include: {
      user: { select: { name: true, email: true } },
      items: { select: { quantity: true } },
    },
  });
  if (!order) throw new Error(`Order ${orderId} not found for email job`);
  const message = renderOrderEmail(template, {
    orderNumber: order.orderNumber,
    customerName: order.user?.name ?? "Customer",
    email: to ?? order.email,
    totalMinor: decimalToMinor(order.grandTotal),
    currency: order.currency,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    createdAt: order.createdAt,
    reason,
  });
  const result = await sendEmail(message);
  return { sent: result.sent, skipped: result.skipped, emailId: result.id };
}

export async function processSearchSyncJob(
  job: Job<JobPayloads["search-sync"]>,
): Promise<{ synced: number }> {
  const { productId, action } = job.data;
  if (action === "delete") {
    await deleteProductFromSearch(productId);
    return { synced: 0 };
  }
  const synced = await syncProductsToSearch([productId]);
  return { synced };
}

export async function processImageJob(
  job: Job<JobPayloads["image-processing"]>,
): Promise<{ imageId: string; url: string }> {
  const processed = await processProductImage(job.data.imageId, job.data.sourceKey);
  return { imageId: processed.imageId, url: processed.url };
}

const OUTBOX_TEMPLATES: Record<string, EmailTemplate> = {
  "order.paid": "order.paid",
  "order.cancelled": "order.cancelled",
  "order.refunded": "order.refunded",
};

export async function processOutboxRelay(): Promise<{ relayed: number; failed: number }> {
  const events = await claimOutboxBatch(50);
  let relayed = 0;
  let failed = 0;
  for (const event of events) {
    try {
      const template = OUTBOX_TEMPLATES[event.topic];
      const payload = event.payload as {
        orderId?: string;
        email?: string;
        reason?: string;
      };
      if (!template || !payload.orderId) {
        throw new Error(`Unsupported outbox event ${event.topic}`);
      }
      const jobId = await getQueue(QUEUE_NAMES.email).add(
        template,
        {
          template,
          orderId: payload.orderId,
          to: payload.email,
          reason: payload.reason,
        },
        { jobId: `outbox-${event.id}` },
      );
      if (!jobId) throw new Error("Email queue did not accept the job");
      await db().outboxEvent.update({
        where: { id: event.id },
        data: { status: "PUBLISHED", processedAt: new Date(), error: null },
      });
      relayed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      const shouldFail = event.attempts >= 10;
      await db().outboxEvent.update({
        where: { id: event.id },
        data: shouldFail
          ? { status: "FAILED", error: message.slice(0, 1000) }
          : {
              status: "PENDING",
              error: message.slice(0, 1000),
              availableAt: new Date(
                Date.now() + Math.min(60_000, 1_000 * 2 ** Math.min(event.attempts, 6)),
              ),
            },
      });
      logger.error({ outboxEventId: event.id, err: message }, "outbox relay failed for event");
    }
  }
  return { relayed, failed };
}

export async function processReservationExpiry(): Promise<{ expired: number }> {
  const expired = await expireReservations(100);
  return { expired };
}

export async function scheduleRepeatableJobs(): Promise<void> {
  const env = getEnv();
  const outboxQueue = getQueue(QUEUE_NAMES.outboxRelay);
  await outboxQueue.add(
    "relay",
    {},
    {
      repeat: { every: env.OUTBOX_POLL_INTERVAL_MS },
      jobId: "outbox-relay-schedule",
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  );
  const expiryQueue = getQueue(QUEUE_NAMES.reservationExpiry);
  await expiryQueue.add(
    "sweep",
    {},
    {
      repeat: { every: env.RESERVATION_SWEEP_INTERVAL_MS },
      jobId: "reservation-expiry-schedule",
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  );
}
