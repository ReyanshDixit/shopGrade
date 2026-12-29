import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { initSentry } from "@/lib/observability/sentry";

const globalForOtel = globalThis as unknown as {
  __shopgradeOtelStarted?: boolean;
};

export async function initObservability(): Promise<void> {
  initSentry();
  const env = getEnv();
  if (!env.OTEL_EXPORTER_OTLP_ENDPOINT || globalForOtel.__shopgradeOtelStarted) {
    return;
  }
  try {
    const { NodeSDK } = await import("@opentelemetry/sdk-node");
    const { OTLPTraceExporter } = await import(
      "@opentelemetry/exporter-trace-otlp-http"
    );
    const { getNodeAutoInstrumentations } = await import(
      "@opentelemetry/auto-instrumentations-node"
    );
    const baseUrl = env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, "");
    const sdk = new NodeSDK({
      serviceName: env.OTEL_SERVICE_NAME,
      traceExporter: new OTLPTraceExporter({ url: `${baseUrl}/v1/traces` }),
      instrumentations: [
        getNodeAutoInstrumentations({
          "@opentelemetry/instrumentation-fs": { enabled: false },
        }),
      ],
    });
    sdk.start();
    globalForOtel.__shopgradeOtelStarted = true;
    const shutdown = () => {
      sdk.shutdown().catch(() => undefined);
    };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
    logger.info({ endpoint: baseUrl }, "OpenTelemetry tracing started");
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "OpenTelemetry initialization failed",
    );
  }
}
