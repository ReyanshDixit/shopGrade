import "dotenv/config";
import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { initObservability } from "@/lib/observability/otel";
import { disconnectDb } from "@/lib/db";
import {
  closeQueues,
  createRedisConnection,
  QUEUE_NAMES,
  type JobPayloads,
  type QueueName,
} from "@/lib/queue/client";
import {
  processEmailJob,
  processImageJob,
  processOutboxRelay,
  processReservationExpiry,
  processSearchSyncJob,
  scheduleRepeatableJobs,
} from "@/lib/queue/processors";

type Processor = (job: Job) => Promise<unknown>;

interface WorkerDefinition {
  name: QueueName;
  processor: Processor;
}

const workers: Worker[] = [];
const connections: IORedis[] = [];
let shuttingDown = false;

async function main(): Promise<void> {
  const env = getEnv();
  await initObservability();

  const definitions: WorkerDefinition[] = [
    { name: QUEUE_NAMES.email, processor: (job) => processEmailJob(job as Job<JobPayloads["emails"]>) },
    {
      name: QUEUE_NAMES.searchSync,
      processor: (job) => processSearchSyncJob(job as Job<JobPayloads["search-sync"]>),
    },
    {
      name: QUEUE_NAMES.imageProcessing,
      processor: (job) => processImageJob(job as Job<JobPayloads["image-processing"]>),
    },
    {
      name: QUEUE_NAMES.outboxRelay,
      processor: () => processOutboxRelay(),
    },
    {
      name: QUEUE_NAMES.reservationExpiry,
      processor: () => processReservationExpiry(),
    },
  ];

  for (const definition of definitions) {
    const connection = createRedisConnection();
    connections.push(connection);
    const worker = new Worker(definition.name, async (job) => {
      const started = performance.now();
      try {
        const result = await definition.processor(job);
        metrics.queueJobs.inc({ queue: definition.name, result: "completed" });
        logger.info(
          {
            queue: definition.name,
            jobId: job.id,
            jobName: job.name,
            durationMs: Math.round(performance.now() - started),
          },
          "job completed",
        );
        return result;
      } catch (error) {
        metrics.queueJobs.inc({ queue: definition.name, result: "failed" });
        logger.error(
          {
            queue: definition.name,
            jobId: job.id,
            attempt: job.attemptsMade + 1,
            err: error instanceof Error ? error.message : String(error),
          },
          "job failed",
        );
        throw error;
      }
    }, {
      connection,
      concurrency: env.WORKER_CONCURRENCY,
      limiter: {
        max: env.WORKER_RATE_LIMIT_MAX,
        duration: env.WORKER_RATE_LIMIT_DURATION_MS,
      },
    });

    worker.on("failed", (job, error) => {
      logger.warn(
        {
          queue: definition.name,
          jobId: job?.id,
          attemptsMade: job?.attemptsMade,
          err: error.message,
        },
        "queue job failed after handler",
      );
    });
    worker.on("error", (error) => {
      logger.error({ queue: definition.name, err: error.message }, "worker error");
    });
    workers.push(worker);
    logger.info(
      {
        queue: definition.name,
        concurrency: env.WORKER_CONCURRENCY,
        rateLimitMax: env.WORKER_RATE_LIMIT_MAX,
        rateLimitDurationMs: env.WORKER_RATE_LIMIT_DURATION_MS,
      },
      "worker started",
    );
  }

  await scheduleRepeatableJobs();
  logger.info("ShopGrade worker ready");
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "worker shutting down gracefully");
  const forceTimer = setTimeout(() => {
    logger.error("graceful shutdown timed out; forcing exit");
    process.exit(1);
  }, 15_000);
  forceTimer.unref();
  try {
    await Promise.all(workers.map((worker) => worker.close()));
    await closeQueues();
    await Promise.all(connections.map((connection) => connection.quit().catch(() => connection.disconnect())));
    await disconnectDb();
    process.exit(0);
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      "error during worker shutdown",
    );
    process.exit(1);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  logger.error(
    { err: reason instanceof Error ? reason.message : String(reason) },
    "unhandled rejection in worker",
  );
});

main().catch((error) => {
  logger.fatal(
    { err: error instanceof Error ? { message: error.message, stack: error.stack } : String(error) },
    "worker failed to start",
  );
  process.exit(1);
});
