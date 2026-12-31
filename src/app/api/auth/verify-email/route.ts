import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { verifyEmailSchema } from "@/lib/validation/auth";
import { verifyEmail } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip }) => {
      const body = parseWithSchema(verifyEmailSchema, await parseJsonBody(request));
      const result = await verifyEmail({ token: body.token, ip });
      return withNoStore(ok(result));
    },
    {
      route: "/api/auth/verify-email",
      rateLimit: { limit: 20, windowMs: 15 * 60_000, keyPrefix: "auth:verify-email" },
    },
  );
}
