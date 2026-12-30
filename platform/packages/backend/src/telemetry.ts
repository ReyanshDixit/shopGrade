import { metrics, SpanStatusCode, trace, type Attributes, type Counter, type Histogram, type Span, type Tracer } from "@opentelemetry/api";
import type { TelemetryConfig } from "./config";

export interface Telemetry {
  readonly enabled: boolean;
  readonly tracer: Tracer;
  readonly auditLatency: Histogram;
  readonly aiReviewDuration: Histogram;
  readonly reportGeneration: Counter;
  readonly proxyFetchDuration: Histogram;
  readonly proxyFetchRequests: Counter;
  readonly productEvents: Counter;
  withSpan<T>(name: string, attributes: Attributes, fn: (span: Span) => Promise<T>): Promise<T>;
  shutdown(): Promise<void>;
}

interface Startable {
  shutdown(): Promise<void>;
}

function buildTelemetry(enabled: boolean, serviceName: string, sdk: Startable | null): Telemetry {
  const tracer = trace.getTracer(serviceName);
  const meter = metrics.getMeter(serviceName);
  const auditLatency = meter.createHistogram("shopgrade.audit.duration", {
    unit: "ms",
    description: "Client-measured audit engine duration when a report is recorded",
  });
  const aiReviewDuration = meter.createHistogram("shopgrade.ai_review.duration", {
    unit: "ms",
    description: "Duration of AI review requests handled by the backend",
  });
  const reportGeneration = meter.createCounter("shopgrade.report.generation", {
    description: "Reports recorded successfully or rejected, used to derive report generation success rate",
  });
  const proxyFetchDuration = meter.createHistogram("shopgrade.proxy.fetch.duration", {
    unit: "ms",
    description: "Duration of URL proxy fetches",
  });
  const proxyFetchRequests = meter.createCounter("shopgrade.proxy.fetch.requests", {
    description: "URL proxy fetch attempts by outcome",
  });
  const productEvents = meter.createCounter("shopgrade.product.events", {
    description: "Opt-in anonymous aggregate product events (no URLs, HTML or identifiers)",
  });
  return {
    enabled,
    tracer,
    auditLatency,
    aiReviewDuration,
    reportGeneration,
    proxyFetchDuration,
    proxyFetchRequests,
    productEvents,
    async withSpan<T>(name: string, attributes: Attributes, fn: (span: Span) => Promise<T>): Promise<T> {
      return tracer.startActiveSpan(name, { attributes }, async (span) => {
        try {
          const result = await fn(span);
          span.setStatus({ code: SpanStatusCode.OK });
          return result;
        } catch (error) {
          span.recordException(error instanceof Error ? error : String(error));
          span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error) });
          throw error;
        } finally {
          span.end();
        }
      });
    },
    async shutdown(): Promise<void> {
      if (sdk) {
        try {
          await sdk.shutdown();
        } catch {
          // Shutdown failures must never block process exit.
        }
      }
    },
  };
}

export function createNoopTelemetry(serviceName = "shopgrade-backend"): Telemetry {
  return buildTelemetry(false, serviceName, null);
}

export async function startTelemetry(config: TelemetryConfig): Promise<Telemetry> {
  if (!config.endpoint) return createNoopTelemetry(config.serviceName);
  try {
    const [{ NodeSDK }, { OTLPTraceExporter }, { OTLPMetricExporter }, { PeriodicExportingMetricReader }, { Resource }] =
      await Promise.all([
        import("@opentelemetry/sdk-node"),
        import("@opentelemetry/exporter-trace-otlp-http"),
        import("@opentelemetry/exporter-metrics-otlp-http"),
        import("@opentelemetry/sdk-metrics"),
        import("@opentelemetry/resources"),
      ]);
    const base = config.endpoint.replace(/\/+$/, "");
    const sdk = new NodeSDK({
      resource: new Resource({ "service.name": config.serviceName }),
      traceExporter: new OTLPTraceExporter({ url: `${base}/v1/traces` }),
      metricReader: new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${base}/v1/metrics` }),
        exportIntervalMillis: config.metricsIntervalMs,
      }),
    });
    sdk.start();
    return buildTelemetry(true, config.serviceName, sdk);
  } catch (error) {
    console.warn(`[shopgrade] OpenTelemetry failed to start, continuing without export: ${error instanceof Error ? error.message : String(error)}`);
    return createNoopTelemetry(config.serviceName);
  }
}
