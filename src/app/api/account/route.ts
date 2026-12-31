import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { deleteAccountSchema } from "@/lib/validation/auth";
import {
  clearAuthCookiesOnResponse,
  clearCartCookieOnResponse,
  requireUser,
} from "@/lib/auth/session";
import { deleteAccount } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest) {
  return withApi(
    request,
    async ({ ip }) => {
      const user = await requireUser();
      const body = parseWithSchema(deleteAccountSchema, await parseJsonBody(request));
      await deleteAccount({
        userId: user.id,
        password: body.password,
        confirm: body.confirm,
        ip,
      });
      const response = withNoStore(ok({ deleted: true }));
      clearAuthCookiesOnResponse(response);
      clearCartCookieOnResponse(response);
      return response;
    },
    {
      route: "/api/account",
      rateLimit: { limit: 10, windowMs: 15 * 60_000, keyPrefix: "api:account:delete" },
    },
  );
}
