import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import {
  REFRESH_COOKIE,
  applyAuthCookies,
  clearAuthCookiesOnResponse,
} from "@/lib/auth/session";
import { rotateRefreshToken } from "@/lib/services/auth-service";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const store = await cookies();
      const rawRefreshToken = store.get(REFRESH_COOKIE)?.value;
      const outcome = await rotateRefreshToken(rawRefreshToken);
      if (outcome.status === "invalid") {
        if (outcome.reused) {
          logger.warn("refresh token reuse detected; token family revoked");
        }
        const response = withNoStore(
          NextResponse.json(
            {
              error: {
                code: "UNAUTHORIZED",
                message: "Session expired. Please sign in again.",
              },
            },
            { status: 401 },
          ),
        );
        clearAuthCookiesOnResponse(response);
        return response;
      }
      const response = withNoStore(ok({ user: outcome.result.user }));
      applyAuthCookies(response, outcome.result.tokens);
      return response;
    },
    {
      route: "/api/auth/refresh",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "auth:refresh" },
    },
  );
}
