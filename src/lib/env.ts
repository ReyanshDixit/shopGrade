import { z } from "zod";

const emptyToUndefined = (value: unknown) =>
  value === "" || value === undefined ? undefined : value;

const optionalUrl = z.preprocess(
  emptyToUndefined,
  z.string().url().optional(),
);

const optionalString = z.preprocess(
  emptyToUndefined,
  z.string().min(1).optional(),
);

const optionalSecret = z.preprocess(
  emptyToUndefined,
  z.string().min(32).optional(),
);

const optionalFlag = z.preprocess(
  emptyToUndefined,
  z.enum(["true", "false"]).transform((value) => value === "true").optional(),
);

const intFromEnv = (fallback: number, min = 0) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(min).default(fallback),
  );

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_URL: optionalString,
  REDIS_URL: optionalString,
  AUTH_SECRET: optionalSecret,
  ACCESS_TOKEN_TTL_SECONDS: intFromEnv(900, 60),
  REFRESH_TOKEN_TTL_DAYS: intFromEnv(30, 1),
  MEILISEARCH_URL: optionalUrl,
  MEILISEARCH_API_KEY: optionalString,
  MEILISEARCH_INDEX: z.string().min(1).default("products"),
  STRIPE_SECRET_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
  STRIPE_API_BASE: optionalUrl,
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  S3_ENDPOINT: optionalUrl,
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_BUCKET: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  S3_PUBLIC_BASE_URL: optionalUrl,
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  CDN_URL_PREFIX: optionalUrl,
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z.string().min(3).default("ShopGrade <orders@shopgrade.local>"),
  OTEL_SERVICE_NAME: z.string().min(1).default("shopgrade"),
  OTEL_EXPORTER_OTLP_ENDPOINT: optionalUrl,
  SENTRY_DSN: optionalString,
  METRICS_TOKEN: optionalString,
  WORKER_CONCURRENCY: intFromEnv(5, 1),
  WORKER_RATE_LIMIT_MAX: intFromEnv(100, 1),
  WORKER_RATE_LIMIT_DURATION_MS: intFromEnv(1000, 100),
  RESERVATION_TTL_MINUTES: intFromEnv(35, 5),
  OUTBOX_POLL_INTERVAL_MS: intFromEnv(10000, 1000),
  RESERVATION_SWEEP_INTERVAL_MS: intFromEnv(60000, 5000),
  RATE_LIMIT_FAIL_CLOSED: optionalFlag,
  SEED_ADMIN_PASSWORD: optionalString,
  SEED_DEMO_PASSWORD: optionalString,
  // Optional AI assistant (OpenAI-compatible or Ollama /v1 endpoint).
  AI_BASE_URL: optionalUrl,
  AI_API_KEY: optionalString,
  AI_MODEL: optionalString,
  AI_TIMEOUT_MS: intFromEnv(12_000, 1_000),
  // Grade agent: local Ollama embeddings + chat model (optional; grounded
  // deterministic tool loop works without it).
  OLLAMA_BASE_URL: optionalUrl,
  OLLAMA_EMBED_MODEL: z.string().min(1).default("nomic-embed-text"),
  OLLAMA_CHAT_MODEL: z.string().min(1).default("qwen2.5:7b-instruct"),
  OLLAMA_TIMEOUT_MS: intFromEnv(8_000, 500),
  AGENT_LLM_ENABLED: optionalFlag,
  // Grade multi-model inference: ollama (local default) | openrouter | nvidia.
  AGENT_PROVIDER: z.preprocess(
    emptyToUndefined,
    z.enum(["ollama", "openrouter", "nvidia"]).default("ollama"),
  ),
  AGENT_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(500).optional(),
  ),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_MODEL: optionalString,
  OPENROUTER_BASE_URL: optionalUrl,
  NVIDIA_API_KEY: optionalString,
  NVIDIA_MODEL: optionalString,
  NVIDIA_BASE_URL: optionalUrl,
  // Optional Supabase storage/CDN adapter. Local S3-compatible storage remains default.
  SUPABASE_URL: optionalUrl,
  SUPABASE_ANON_KEY: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,
  SUPABASE_STORAGE_BUCKET: optionalString,
  SUPABASE_MEDIA_PUBLIC_BASE_URL: optionalUrl,
  // Optional India payments (Razorpay). Stripe + Cash on Delivery work without these.
  RAZORPAY_KEY_ID: optionalString,
  RAZORPAY_KEY_SECRET: optionalString,
  RAZORPAY_WEBHOOK_SECRET: optionalString,
  PAYMENTS_DEMO_MODE: optionalFlag,
  PAYMENTS_COD_ENABLED: optionalFlag,
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      throw new Error(`Invalid environment configuration: ${issues}`);
    }
    cachedEnv = parsed.data;
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

let ephemeralAuthSecret: string | undefined;

export function getAuthSecret(): string {
  const env = getEnv();
  if (env.AUTH_SECRET) {
    if (env.AUTH_SECRET.startsWith("replace-with-") || env.AUTH_SECRET.includes("development-only-secret")) {
      throw new Error("AUTH_SECRET must be a unique randomly generated secret");
    }
    return env.AUTH_SECRET;
  }
  if (env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET must be set in production");
  }
  ephemeralAuthSecret ??= Array.from(
    globalThis.crypto.getRandomValues(new Uint8Array(32)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  return ephemeralAuthSecret;
}

export function isProduction(): boolean {
  return getEnv().NODE_ENV === "production";
}

export function isRedisConfigured(): boolean {
  return Boolean(getEnv().REDIS_URL);
}

export function isStripeConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

export function isMeiliConfigured(): boolean {
  return Boolean(getEnv().MEILISEARCH_URL);
}

export function isS3Configured(): boolean {
  const env = getEnv();
  return Boolean(
    env.S3_ENDPOINT &&
      env.S3_BUCKET &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY &&
      env.S3_PUBLIC_BASE_URL,
  );
}

export function isGoogleOAuthConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function isEmailConfigured(): boolean {
  return Boolean(getEnv().RESEND_API_KEY);
}

export function isMetricsPublicInDev(): boolean {
  return getEnv().NODE_ENV !== "production" && !getEnv().METRICS_TOKEN;
}

export function isAiConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.AI_MODEL && (env.AI_BASE_URL || env.AI_API_KEY));
}

export function isOllamaConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.OLLAMA_BASE_URL);
}

/** True when Grade should ask the configured chat provider to plan tool calls. */
export function isGradeLlmEnabled(): boolean {
  const env = getEnv();
  if (env.AGENT_LLM_ENABLED === false) return false;
  if (env.AGENT_PROVIDER === "openrouter") return Boolean(env.OPENROUTER_API_KEY);
  if (env.AGENT_PROVIDER === "nvidia") return Boolean(env.NVIDIA_API_KEY);
  return Boolean(env.OLLAMA_BASE_URL);
}

export function isSupabaseConfigured(): boolean {
  const env = getEnv();
  return Boolean(
    env.SUPABASE_URL &&
      env.SUPABASE_SERVICE_ROLE_KEY &&
      env.SUPABASE_STORAGE_BUCKET,
  );
}

export function isRazorpayConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
}
