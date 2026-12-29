import * as Sentry from "@sentry/node";
import { getEnv } from "@/lib/env";

let sentryInitialized = false;

export function initSentry(): void {
  if (sentryInitialized) return;
  const env = getEnv();
  if (!env.SENTRY_DSN) return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: env.NODE_ENV === "production" ? 0.1 : 1,
  });
  sentryInitialized = true;
}

export function captureException(
  error: unknown,
  context?: Record<string, unknown>,
): void {
  if (!sentryInitialized) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
}
