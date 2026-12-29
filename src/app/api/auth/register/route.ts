import type { NextRequest } from "next/server";
import {
  created,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { registerSchema } from "@/lib/validation/schemas";
import {
  clearCartCookie,
  getCartToken,
  setAuthCookies,
} from "@/lib/auth/session";
import { registerUser } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const body = parseWithSchema(registerSchema, await parseJsonBody(request));
      const guestToken = await getCartToken();
      const result = await registerUser({
        name: body.name,
        email: body.email,
        password: body.password,
        guestToken,
        ip,
      });
      await setAuthCookies(result.tokens);
      if (guestToken) await clearCartCookie();
      log.info({ userId: result.user.id }, "user registered");
      return withNoStore(created({ user: result.user, mergedCart: result.mergedCart }));
    },
    {
      route: "/api/auth/register",
      rateLimit: { limit: 10, windowMs: 60_000, keyPrefix: "auth:register" },
    },
  );
}
