import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import cors from "@fastify/cors";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { API_KEY_HEADER, hashApiKey, isApiKeyFormat } from "./api-keys";
import { createBillingProvider, BillingError, type BillingEvent, type BillingProvider } from "./billing";
import type { AppConfig } from "./config";
import { MemoryRepository } from "./memory-repo";
import { PostgresRepository } from "./postgres-repo";
import type { PlanId } from "./plans";
import { fetchStoreHtml, ProxyError } from "./proxy";
import { SlidingWindowRateLimiter, type RateLimitDecision, type RateLimitRoute } from "./rate-limit";
import type { Repository } from "./repository";
import { appRouter, createContext } from "./router";
import { shareTokenSchema } from "./schemas";
import { createNoopTelemetry, type Telemetry } from "./telemetry";

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: string;
  }
}

export interface BuildAppOptions {
  config: AppConfig;
  repo?: Repository;
  billing?: BillingProvider;
  telemetry?: Telemetry;
  now?: () => number;
  generateId?: (prefix: string) => string;
  fetchImpl?: typeof fetch;
  /** Optional shared limiter instance (useful for tests or pre-seeded buckets). */
  rateLimiter?: SlidingWindowRateLimiter;
}

export interface BillingApplyResult {
  applied: boolean;
  /** True when the provider event id was already recorded and nothing was reapplied. */
  duplicate?: boolean;
  workspaceId?: string;
  plan?: PlanId;
}

const BILLING_EVENT_PROVIDER = "stripe";

/**
 * Applies a verified billing event to the workspace and records it in the
 * idempotency ledger when the provider supplied an event id (Stripe's
 * `evt_...`). Replayed deliveries of the same event id are acknowledged
 * without mutating the workspace again. A failed attempt releases the claim so
 * the next retry can apply it.
 */
export async function applyBillingEvent(
  repo: Repository,
  event: BillingEvent,
  nowMs: number = Date.now(),
): Promise<BillingApplyResult> {
  if (event.type === "ignored") return { applied: false };
  const eventId = event.eventId;
  if (eventId) {
    const claimed = await repo.claimBillingEvent({
      provider: BILLING_EVENT_PROVIDER,
      eventId,
      eventType: event.type,
      receivedAt: new Date(nowMs).toISOString(),
    });
    if (!claimed) {
      const existing = await repo.getBillingEvent(BILLING_EVENT_PROVIDER, eventId);
      return {
        applied: false,
        duplicate: true,
        workspaceId: existing?.workspaceId ?? undefined,
        plan: (existing?.plan as PlanId | null) ?? undefined,
      };
    }
  }
  try {
    let workspace = event.workspaceId ? await repo.getWorkspace(event.workspaceId) : null;
    if (!workspace && event.customerId) workspace = await repo.findWorkspaceByCustomerId(event.customerId);
    if (!workspace) {
      if (eventId) {
        await repo.completeBillingEvent(BILLING_EVENT_PROVIDER, eventId, {
          status: "ignored",
          workspaceId: event.workspaceId,
          plan: null,
          processedAt: new Date(nowMs).toISOString(),
        });
      }
      return { applied: false, duplicate: false };
    }
    if (event.type === "checkout.completed") {
      const updated = await repo.updateWorkspace(workspace.id, {
        plan: event.plan ?? workspace.plan,
        billingCustomerId: event.customerId ?? workspace.billingCustomerId,
        stripeSubscriptionId: event.subscriptionId ?? workspace.stripeSubscriptionId,
      });
      if (eventId) {
        await repo.completeBillingEvent(BILLING_EVENT_PROVIDER, eventId, {
          status: "processed",
          workspaceId: workspace.id,
          plan: updated?.plan ?? null,
          processedAt: new Date(nowMs).toISOString(),
        });
      }
      return { applied: Boolean(updated), duplicate: false, workspaceId: workspace.id, plan: updated?.plan };
    }
    const updated = await repo.updateWorkspace(workspace.id, {
      plan: event.active ? event.plan : "free",
      billingCustomerId: event.customerId ?? workspace.billingCustomerId,
      stripeSubscriptionId: event.active ? event.subscriptionId ?? workspace.stripeSubscriptionId : null,
    });
    if (eventId) {
      await repo.completeBillingEvent(BILLING_EVENT_PROVIDER, eventId, {
        status: "processed",
        workspaceId: workspace.id,
        plan: updated?.plan ?? null,
        processedAt: new Date(nowMs).toISOString(),
      });
    }
    return { applied: Boolean(updated), duplicate: false, workspaceId: workspace.id, plan: updated?.plan };
  } catch (error) {
    if (eventId) await repo.releaseBillingEvent(BILLING_EVENT_PROVIDER, eventId).catch(() => undefined);
    throw error;
  }
}

function rateLimitRoute(url: string): RateLimitRoute | null {
  const path = url.split("?", 1)[0] ?? url;
  if (path === "/trpc" || path.startsWith("/trpc/")) return "trpc";
  if (path === "/api/fetch-store") return "fetchStore";
  if (path === "/api/billing/webhook") return "billingWebhook";
  return null;
}

function trpcWorkspaceId(url: string, body: unknown): string | null {
  if (body && typeof body === "object") {
    const record = body as { workspaceId?: unknown; json?: unknown };
    if (typeof record.workspaceId === "string" && record.workspaceId.length > 0) return record.workspaceId;
    if (record.json && typeof record.json === "object") {
      const nested = (record.json as { workspaceId?: unknown }).workspaceId;
      if (typeof nested === "string" && nested.length > 0) return nested;
    }
  }
  const queryIndex = url.indexOf("?");
  if (queryIndex >= 0) {
    const params = new URLSearchParams(url.slice(queryIndex + 1));
    const raw = params.get("input");
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { workspaceId?: unknown };
        if (parsed && typeof parsed === "object" && typeof parsed.workspaceId === "string" && parsed.workspaceId.length > 0) {
          return parsed.workspaceId;
        }
      } catch {
        // Malformed tRPC input is rejected downstream; it simply has no workspace bucket.
      }
    }
  }
  return null;
}

function sendRateLimited(reply: FastifyReply, decision: RateLimitDecision): void {
  reply.header("retry-after", String(decision.retryAfterSeconds));
  reply.header("x-ratelimit-limit", String(decision.limit));
  reply.header("x-ratelimit-remaining", String(decision.remaining));
  reply.header("x-ratelimit-reset", String(Math.ceil(decision.resetAt / 1000)));
  reply.status(429).send({
    error: {
      code: "RATE_LIMITED",
      message: `Too many requests. Retry in ${decision.retryAfterSeconds} second(s).`,
      retryAfterSeconds: decision.retryAfterSeconds,
    },
  });
}

function isAllowedOrigin(config: AppConfig, origin: string): boolean {
  if (config.webOrigins.includes("*") || config.webOrigins.includes(origin)) return true;
  if (origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://") || origin.startsWith("safari-web-extension://")) {
    return true;
  }
  return false;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options;
  const repo = options.repo ?? (config.databaseUrl ? new PostgresRepository(config.databaseUrl) : new MemoryRepository());
  await repo.init();
  const telemetry = options.telemetry ?? createNoopTelemetry(config.telemetry.serviceName);
  const billing = options.billing ?? createBillingProvider(config.billing);
  const now = options.now ?? (() => Date.now());
  const rateLimiter = options.rateLimiter ?? new SlidingWindowRateLimiter(now);
  const ctx = createContext({
    config,
    repo,
    billing,
    telemetry,
    now,
    generateId: options.generateId,
    fetchImpl: options.fetchImpl,
  });

  const app = Fastify({
    logger:
      config.nodeEnv === "test"
        ? false
        : {
            level: process.env.LOG_LEVEL ?? "info",
            redact: ["req.headers.authorization", "req.headers.cookie", "req.headers[\"x-workspace-id\"]"],
          },
    bodyLimit: config.bodyLimitBytes,
    trustProxy: true,
  });

  app.addContentTypeParser("application/json", { parseAs: "string" }, (request, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    request.rawBody = text;
    if (text.trim().length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      const error = new Error("Request body is not valid JSON.") as Error & { statusCode?: number; code?: string };
      error.statusCode = 400;
      error.code = "INVALID_JSON";
      done(error, undefined);
    }
  });

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      callback(null, isAllowedOrigin(config, origin));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["content-type", API_KEY_HEADER],
    maxAge: 86_400,
  });

  if (config.rateLimit.enabled) {
    const { windowMs, limits } = config.rateLimit;
    app.addHook("preHandler", async (request, reply) => {
      const route = rateLimitRoute(request.url);
      if (!route) return;
      const limit = limits[route];
      const ip = request.ip || request.socket.remoteAddress || "unknown";
      const decision = rateLimiter.check(`${route}:ip:${ip}`, limit, windowMs);
      if (!decision.allowed) {
        sendRateLimited(reply, decision);
        return reply;
      }
      if (route === "trpc") {
        const workspaceId = trpcWorkspaceId(request.url, request.body);
        if (workspaceId) {
          const workspaceDecision = rateLimiter.check(`trpc:workspace:${workspaceId}`, limit, windowMs);
          if (!workspaceDecision.allowed) {
            sendRateLimited(reply, workspaceDecision);
            return reply;
          }
        }
      }
    });
  }

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ProxyError) {
      reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
      return;
    }
    if (error instanceof BillingError) {
      reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
      return;
    }
    const failure = error as { statusCode?: unknown; code?: unknown; message?: unknown };
    const statusCode = typeof failure.statusCode === "number" && failure.statusCode >= 400 ? failure.statusCode : 500;
    const code = typeof failure.code === "string" ? failure.code : statusCode === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR";
    const rawMessage = typeof failure.message === "string" && failure.message ? failure.message : "Unexpected server error.";
    const message = statusCode >= 500 && config.nodeEnv === "production" ? "Unexpected server error." : rawMessage;
    if (statusCode >= 500) request.log.error({ err: error }, "request failed");
    reply.status(statusCode).send({ error: { code, message } });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({ error: { code: "NOT_FOUND", message: `Route ${request.method} ${request.url} was not found.` } });
  });

  app.addHook("onClose", async () => {
    await repo.close();
  });

  app.get("/health", async () => ({
    ok: true,
    service: config.telemetry.serviceName,
    version: "1.0.0",
    time: new Date(now()).toISOString(),
    repository: config.databaseUrl ? "postgres" : "memory",
    billing: billing.name,
    aiConfigured: Boolean(config.ai.endpoint),
  }));

  app.all("/trpc/*", async (request, reply) => {
    const headerValue = request.headers[API_KEY_HEADER];
    const rawApiKey = (Array.isArray(headerValue) ? headerValue[0] : headerValue)?.trim();
    let requestCtx = ctx;
    if (rawApiKey) {
      const record = isApiKeyFormat(rawApiKey) ? await repo.getApiKeyByHash(hashApiKey(rawApiKey)) : null;
      if (!record || record.revokedAt) {
        reply.status(401).send({ error: { code: "INVALID_API_KEY", message: "The x-api-key header is invalid or revoked." } });
        return;
      }
      await repo.touchApiKey(record.id, new Date(now()).toISOString());
      requestCtx = {
        ...ctx,
        apiKey: { keyId: record.id, workspaceId: record.workspaceId, scopes: record.scopes },
      };
    }
    const host = request.headers.host ?? `localhost:${config.port}`;
    const url = new URL(request.url, `${request.protocol}://${host}`);
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) headers.append(key, item);
      } else {
        headers.set(key, String(value));
      }
    }
    headers.delete("content-length");
    headers.delete("host");
    headers.delete("connection");
    const method = request.method.toUpperCase();
    const hasBody = method !== "GET" && method !== "HEAD" && request.body !== undefined && request.body !== null;
    if (hasBody) headers.set("content-type", "application/json");
    const fetchRequest = new Request(url, {
      method,
      headers,
      body: hasBody ? JSON.stringify(request.body) : undefined,
    });
    const response = await fetchRequestHandler({
      endpoint: "/trpc",
      req: fetchRequest,
      router: appRouter,
      createContext: () => requestCtx,
    });
    reply.status(response.status);
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === "content-length") return;
      reply.header(key, value);
    });
    return reply.send(Buffer.from(await response.arrayBuffer()));
  });

  app.post("/api/fetch-store", async (request, reply) => {
    const body = (request.body ?? {}) as { url?: unknown };
    if (typeof body.url !== "string" || body.url.trim().length === 0 || body.url.length > 2048) {
      reply.status(400).send({ error: { code: "INVALID_URL", message: "Body must include a url string (max 2048 characters)." } });
      return;
    }
    return telemetry.withSpan("proxy.fetch_store", { "http.route": "/api/fetch-store" }, async (span) => {
      const started = Date.now();
      try {
        const result = await fetchStoreHtml(body.url as string, {
          allowPrivate: config.allowPrivateProxy,
          timeoutMs: config.proxyTimeoutMs,
          maxBytes: config.proxyMaxBytes,
        });
        telemetry.proxyFetchDuration.record(Math.max(0, Date.now() - started), { outcome: "success" });
        telemetry.proxyFetchRequests.add(1, { outcome: "success" });
        span.setAttribute("proxy.status", result.status);
        span.setAttribute("proxy.bytes", result.bytes);
        span.setAttribute("proxy.redirects", result.redirects);
        return {
          url: result.finalUrl,
          requestedUrl: result.url,
          status: result.status,
          html: result.html,
          headers: result.headers,
          bytes: result.bytes,
          elapsedMs: result.elapsedMs,
          redirects: result.redirects,
        };
      } catch (error) {
        const code = error instanceof ProxyError ? error.code : "PROXY_ERROR";
        telemetry.proxyFetchDuration.record(Math.max(0, Date.now() - started), { outcome: "error" });
        telemetry.proxyFetchRequests.add(1, { outcome: "error", code });
        span.setAttribute("proxy.error_code", code);
        throw error;
      }
    });
  });

  app.get<{ Params: { token: string } }>("/api/reports/:token", async (request, reply) => {
    const parsed = shareTokenSchema.safeParse(request.params.token);
    if (!parsed.success) {
      reply.status(404).send({ error: { code: "NOT_FOUND", message: "Share link not found." } });
      return;
    }
    const share = await repo.getShare(parsed.data);
    if (!share) {
      reply.status(404).send({ error: { code: "NOT_FOUND", message: "Share link not found." } });
      return;
    }
    if (share.expiresAt && new Date(share.expiresAt).getTime() <= now()) {
      reply.status(404).send({ error: { code: "NOT_FOUND", message: "This share link has expired." } });
      return;
    }
    return {
      report: share.report,
      whiteLabelName: share.whiteLabelName,
      sharedAt: share.createdAt,
      expiresAt: share.expiresAt,
    };
  });

  app.post("/api/billing/webhook", async (request) => {
    if (billing.name !== "stripe") {
      throw new BillingError(400, "WEBHOOK_UNSUPPORTED", "Billing webhooks are only accepted when BILLING_PROVIDER=stripe.");
    }
    const rawBody = request.rawBody ?? JSON.stringify(request.body ?? {});
    const signature = request.headers["stripe-signature"];
    const event = billing.verifyWebhook(rawBody, Array.isArray(signature) ? signature[0] : signature, now());
    const result = await applyBillingEvent(repo, event, now());
    return { received: true, type: event.type, ...result };
  });

  app.post("/api/analytics/events", async (request, reply) => {
    const body = (request.body ?? {}) as { event?: unknown; mode?: unknown; grade?: unknown; provider?: unknown };
    const allowedEvents = new Set(["audit_completed", "share_created", "ai_review_completed", "sync_enabled"]);
    if (typeof body.event !== "string" || !allowedEvents.has(body.event)) {
      reply.status(400).send({ error: { code: "INVALID_EVENT", message: "event must be one of the allowed product event names." } });
      return;
    }
    const labels: Record<string, string> = { event: body.event };
    if (typeof body.mode === "string" && ["live", "snapshot", "extension", "cli", "web"].includes(body.mode)) labels.mode = body.mode;
    if (typeof body.grade === "string" && ["A", "B", "C", "D", "F"].includes(body.grade)) labels.grade = body.grade;
    if (typeof body.provider === "string" && ["ollama", "openai"].includes(body.provider)) labels.provider = body.provider;
    telemetry.productEvents.add(1, labels);
    reply.status(202).send({ ok: true });
  });

  app.post("/api/billing/mock-upgrade", async (request, reply) => {
    if (billing.name !== "mock") {
      reply.status(403).send({ error: { code: "FORBIDDEN", message: "Mock upgrades are disabled when a real billing provider is configured." } });
      return;
    }
    const body = (request.body ?? {}) as { workspaceId?: unknown; plan?: unknown };
    if (typeof body.workspaceId !== "string" || (body.plan !== "free" && body.plan !== "pro" && body.plan !== "agency")) {
      reply.status(400).send({ error: { code: "BAD_REQUEST", message: "Body must include workspaceId and plan (free | pro | agency)." } });
      return;
    }
    const workspace = await repo.updateWorkspace(body.workspaceId, { plan: body.plan });
    if (!workspace) {
      reply.status(404).send({ error: { code: "NOT_FOUND", message: "Workspace not found." } });
      return;
    }
    return { workspace };
  });

  return app;
}
