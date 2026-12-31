export interface AiServerConfig {
  provider: "ollama" | "openai";
  endpoint: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

export interface BillingConfig {
  provider: "mock" | "stripe";
  stripeSecretKey: string;
  stripeWebhookSecret: string;
  pricePro: string;
  priceAgency: string;
  successUrl: string;
  cancelUrl: string;
}

export interface TelemetryConfig {
  serviceName: string;
  endpoint: string | null;
  metricsIntervalMs: number;
}

export interface RateLimitLimits {
  trpc: number;
  fetchStore: number;
  billingWebhook: number;
}

export interface RateLimitConfig {
  enabled: boolean;
  windowMs: number;
  limits: RateLimitLimits;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  webOrigins: string[];
  allowPrivateProxy: boolean;
  proxyTimeoutMs: number;
  proxyMaxBytes: number;
  bodyLimitBytes: number;
  databaseUrl: string | null;
  ai: AiServerConfig;
  billing: BillingConfig;
  telemetry: TelemetryConfig;
  rateLimit: RateLimitConfig;
}

function intValue(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function listValue(raw: string | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  const parts = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : fallback;
}

function boolValue(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const aiProvider = env.AI_PROVIDER === "openai" ? "openai" : "ollama";
  const billingProvider = env.BILLING_PROVIDER === "stripe" ? "stripe" : "mock";
  const webOrigin = env.WEB_ORIGIN ?? "http://localhost:5173";
  const origins = listValue(webOrigin, ["http://localhost:5173"]);
  return {
    nodeEnv: env.NODE_ENV ?? "development",
    port: intValue(env.PORT, 4318, 1, 65535),
    host: env.HOST ?? "0.0.0.0",
    webOrigins: origins,
    allowPrivateProxy: env.ALLOW_PRIVATE_PROXY === "true",
    proxyTimeoutMs: intValue(env.PROXY_TIMEOUT_MS, 12_000, 1_000, 60_000),
    proxyMaxBytes: intValue(env.PROXY_MAX_BYTES, 3 * 1024 * 1024, 64 * 1024, 10 * 1024 * 1024),
    bodyLimitBytes: intValue(env.BODY_LIMIT_BYTES, 1024 * 1024, 64 * 1024, 4 * 1024 * 1024),
    databaseUrl: env.DATABASE_URL && env.DATABASE_URL.trim() ? env.DATABASE_URL.trim() : null,
    ai: {
      provider: aiProvider,
      endpoint: env.AI_ENDPOINT ?? "",
      model: env.AI_MODEL ?? (aiProvider === "openai" ? "gpt-4o-mini" : "llama3.1:8b"),
      apiKey: env.AI_API_KEY ?? "",
      timeoutMs: intValue(env.AI_TIMEOUT_MS, 45_000, 1_000, 180_000),
    },
    billing: {
      provider: billingProvider,
      stripeSecretKey: env.STRIPE_SECRET_KEY ?? "",
      stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET ?? "",
      pricePro: env.STRIPE_PRICE_PRO ?? "",
      priceAgency: env.STRIPE_PRICE_AGENCY ?? "",
      successUrl: env.BILLING_SUCCESS_URL ?? `${origins[0]}/app?billing=success`,
      cancelUrl: env.BILLING_CANCEL_URL ?? `${origins[0]}/app?billing=cancelled`,
    },
    telemetry: {
      serviceName: env.OTEL_SERVICE_NAME ?? "shopgrade-backend",
      endpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT && env.OTEL_EXPORTER_OTLP_ENDPOINT.trim() ? env.OTEL_EXPORTER_OTLP_ENDPOINT.trim() : null,
      metricsIntervalMs: intValue(env.OTEL_METRICS_EXPORT_INTERVAL_MS, 15_000, 1_000, 300_000),
    },
    rateLimit: {
      enabled: boolValue(env.RATE_LIMIT_ENABLED, true),
      windowMs: intValue(env.RATE_LIMIT_WINDOW_MS, 60_000, 1_000, 3_600_000),
      limits: {
        trpc: intValue(env.RATE_LIMIT_TRPC_MAX, 300, 1, 100_000),
        fetchStore: intValue(env.RATE_LIMIT_FETCH_STORE_MAX, 30, 1, 10_000),
        billingWebhook: intValue(env.RATE_LIMIT_WEBHOOK_MAX, 120, 1, 10_000),
      },
    },
  };
}
