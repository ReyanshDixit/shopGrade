import { Queue, type JobsOptions } from "bullmq";
import IORedis from "ioredis";
import { getEnv, isRedisConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";

export const QUEUE_NAMES = {
  email: "emails",
  searchSync: "search-sync",
  imageProcessing: "image-processing",
  outboxRelay: "outbox-relay",
  reservationExpiry: "reservation-expiry",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export type EmailTemplate = "order.paid" | "order.cancelled" | "order.refunded";

export interface JobPayloads {
  emails: {
    template: EmailTemplate;
    orderId: string;
    to?: string;
    reason?: string;
  };
  "search-sync": {
    productId: string;
    action: "upsert" | "delete";
  };
  "image-processing": {
    imageId: string;
    sourceKey: string;
  };
  "outbox-relay": Record<string, never>;
  "reservation-expiry": Record<string, never>;
}

let queueConnection: IORedis | null = null;
const queueCache = new Map<QueueName, Queue>();

export function createRedisConnection(): IORedis {
  const url = getEnv().REDIS_URL;
  if (!url) throw new Error("REDIS_URL is not configured");
  return new IORedis(url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export function getQueueConnection(): IORedis {
  if (!queueConnection) {
    queueConnection = createRedisConnection();
    queueConnection.on("error", (error) => {
      logger.warn({ err: error.message }, "queue redis connection error");
    });
  }
  return queueConnection;
}

export function getQueue<T extends QueueName>(name: T): Queue<JobPayloads[T]> {
  const existing = queueCache.get(name);
  if (existing) return existing as Queue<JobPayloads[T]>;
  const queue = new Queue<JobPayloads[T]>(name, {
    connection: getQueueConnection(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 2_000 },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    },
  });
  queueCache.set(name, queue as unknown as Queue);
  return queue;
}

export async function enqueue<T extends QueueName>(
  queueName: T,
  jobName: string,
  data: JobPayloads[T],
  options?: JobsOptions,
): Promise<string | null> {
  if (!isRedisConfigured()) {
    logger.warn({ queue: queueName, jobName }, "REDIS_URL not configured; background job skipped");
    return null;
  }
  try {
    const job = await (getQueue(queueName) as Queue).add(jobName, data, options);
    return job.id ?? null;
  } catch (error) {
    logger.error(
      {
        queue: queueName,
        jobName,
        err: error instanceof Error ? error.message : String(error),
      },
      "failed to enqueue background job",
    );
    return null;
  }
}

export async function closeQueues(): Promise<void> {
  await Promise.all([...queueCache.values()].map((queue) => queue.close().catch(() => undefined)));
  queueCache.clear();
  if (queueConnection) {
    await queueConnection.quit().catch(() => queueConnection?.disconnect());
    queueConnection = null;
  }
}
