import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError, type ZodTypeAny, type z } from "zod";
import type { Logger } from "pino";
import { ApiError, forbidden } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { createRequestLogger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { captureException } from "@/lib/observability/sentry";
import { enforceRateLimit } from "@/lib/rate-limit";

export interface ApiContext {
  requestId: string;
  ip: string;
  log: Logger;
  route: string;
}

export interface WithApiOptions {
  route?: string;
  skipCsrf?: boolean;
  rateLimit?: {
    limit: number;
    windowMs: number;
    keyPrefix: string;
  };
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

function allowedHosts(request: Request): Set<string> {
  const hosts = new Set<string>();
  const host = request.headers.get("host");
  if (host) hosts.add(host);
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost) {
    const first = forwardedHost.split(",")[0]?.trim();
    if (first) hosts.add(first);
  }
  try {
    hosts.add(new URL(getEnv().APP_URL).host);
  } catch {
    hosts.add("localhost:3000");
  }
  return hosts;
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) {
    if (request.headers.get("sec-fetch-site") === "cross-site") {
      throw forbidden("Cross-site request blocked");
    }
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw forbidden("Invalid origin");
  }
  if (!allowedHosts(request).has(originHost)) {
    throw forbidden("Cross-origin request blocked");
  }
}

function normalizeRoute(pathname: string): string {
  return pathname
    .replace(/^\/api\/products\/[^/]+$/, "/api/products/:slug")
    .replace(/^\/api\/admin\/products\/[^/]+/, "/api/admin/products/:id")
    .replace(/^\/api\/cart\/items\/[^/]+/, "/api/cart/items/:itemId")
    .replace(/^\/api\/admin\/orders\/[^/]+/, "/api/admin/orders/:id")
    .replace(/^\/api\/orders\/[^/]+/, "/api/orders/:id");
}

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}

export function created<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, { ...init, status: 201 });
}

export function withNoStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json");
  }
  const text = await request.text();
  if (text.length > 1_000_000) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}

export function parseWithSchema<S extends ZodTypeAny>(
  schema: S,
  data: unknown,
): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ApiError(422, "VALIDATION_ERROR", "Request validation failed", {
      details: result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

export async function withApi(
  request: Request,
  handler: (context: ApiContext) => Promise<Response>,
  options: WithApiOptions = {},
): Promise<Response> {
  const requestId =
    request.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
  const pathname = new URL(request.url).pathname;
  const route = options.route ?? normalizeRoute(pathname);
  const ip = clientIpFromRequest(request);
  const log = createRequestLogger(requestId, {
    method: request.method,
    route,
    ip,
  });
  const startedAt = performance.now();
  let status = 500;

  try {
    if (MUTATING_METHODS.has(request.method) && !options.skipCsrf) {
      assertSameOrigin(request);
    }
    if (options.rateLimit) {
      await enforceRateLimit({
        key: `${options.rateLimit.keyPrefix}:${ip}`,
        limit: options.rateLimit.limit,
        windowMs: options.rateLimit.windowMs,
      });
    }
    const response = await handler({ requestId, ip, log, route });
    status = response.status;
    response.headers.set("x-request-id", requestId);
    return response;
  } catch (error) {
    if (error instanceof ZodError) {
      status = 422;
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Request validation failed",
            details: error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
            requestId,
          },
        },
        { status, headers: { "x-request-id": requestId } },
      );
    }
    if (error instanceof ApiError) {
      status = error.status;
      if (status >= 500) log.error({ err: error.message, code: error.code }, "api error");
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
            requestId,
          },
        },
        {
          status,
          headers: { ...(error.headers ?? {}), "x-request-id": requestId },
        },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        status = 409;
        return NextResponse.json(
          {
            error: {
              code: "CONFLICT",
              message: "A record with these details already exists",
              requestId,
            },
          },
          { status, headers: { "x-request-id": requestId } },
        );
      }
      if (error.code === "P2025") {
        status = 404;
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "Resource not found", requestId } },
          { status, headers: { "x-request-id": requestId } },
        );
      }
    }
    log.error(
      {
        err: error instanceof Error ? { message: error.message, stack: error.stack } : String(error),
      },
      "unhandled api error",
    );
    captureException(error, { requestId, route });
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Something went wrong. Please try again.",
          requestId,
        },
      },
      { status: 500, headers: { "x-request-id": requestId } },
    );
  } finally {
    const durationMs = performance.now() - startedAt;
    const labels = {
      method: request.method,
      route,
      status: String(status),
    };
    metrics.httpRequests.inc(labels);
    metrics.httpDuration.observe(labels, durationMs / 1000);
    log.info({ status, durationMs: Math.round(durationMs * 100) / 100 }, "request completed");
  }
}
