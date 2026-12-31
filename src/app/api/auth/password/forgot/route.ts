import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { forgotPasswordSchema } from "@/lib/validation/auth";
import { requestPasswordReset } from "@/lib/services/auth-service";

export const runtime = "nodejs";

const GENERIC_MESSAGE =
  "If an account exists for that email, we have sent instructions to reset your password.";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip }) => {
      const body = parseWithSchema(forgotPasswordSchema, await parseJsonBody(request));
      await requestPasswordReset({ email: body.email, ip });
      return withNoStore(ok({ ok: true, message: GENERIC_MESSAGE }));
    },
    {
      route: "/api/auth/password/forgot",
      rateLimit: { limit: 5, windowMs: 15 * 60_000, keyPrefix: "auth:password-forgot" },
    },
  );
}
