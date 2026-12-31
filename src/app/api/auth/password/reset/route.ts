import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { resetPasswordSchema } from "@/lib/validation/auth";
import { clearAuthCookiesOnResponse } from "@/lib/auth/session";
import { resetPassword } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip }) => {
      const body = parseWithSchema(resetPasswordSchema, await parseJsonBody(request));
      await resetPassword({ token: body.token, newPassword: body.password, ip });
      const response = withNoStore(ok({ ok: true }));
      // Every refresh token was revoked, so remove any cookies held by this browser too.
      clearAuthCookiesOnResponse(response);
      return response;
    },
    {
      route: "/api/auth/password/reset",
      rateLimit: { limit: 10, windowMs: 15 * 60_000, keyPrefix: "auth:password-reset" },
    },
  );
}
