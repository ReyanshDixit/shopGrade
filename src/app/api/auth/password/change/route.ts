import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { changePasswordSchema } from "@/lib/validation/auth";
import { clearAuthCookiesOnResponse, requireUser } from "@/lib/auth/session";
import { changePassword } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip }) => {
      const user = await requireUser();
      const body = parseWithSchema(changePasswordSchema, await parseJsonBody(request));
      const result = await changePassword({
        userId: user.id,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        ip,
      });
      const response = withNoStore(ok(result));
      // All refresh tokens were revoked; force a clean sign-in with the new password.
      clearAuthCookiesOnResponse(response);
      return response;
    },
    {
      route: "/api/auth/password/change",
      rateLimit: { limit: 5, windowMs: 15 * 60_000, keyPrefix: "auth:password-change" },
    },
  );
}
