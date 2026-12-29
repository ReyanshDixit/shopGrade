import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { loginSchema } from "@/lib/validation/schemas";
import {
  clearCartCookie,
  getCartToken,
  setAuthCookies,
} from "@/lib/auth/session";
import { loginUser } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const body = parseWithSchema(loginSchema, await parseJsonBody(request));
      const guestToken = await getCartToken();
      const result = await loginUser({
        email: body.email,
        password: body.password,
        guestToken,
        ip,
      });
      await setAuthCookies(result.tokens);
      if (guestToken) await clearCartCookie();
      log.info({ userId: result.user.id }, "user logged in");
      return withNoStore(ok({ user: result.user, mergedCart: result.mergedCart }));
    },
    {
      route: "/api/auth/login",
      rateLimit: { limit: 10, windowMs: 60_000, keyPrefix: "auth:login" },
    },
  );
}
