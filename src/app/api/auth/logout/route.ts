import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { ok, withApi, withNoStore } from "@/lib/http";
import {
  REFRESH_COOKIE,
  clearAuthCookiesOnResponse,
} from "@/lib/auth/session";
import { logoutRefreshToken } from "@/lib/services/auth-service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const store = await cookies();
      const rawRefreshToken = store.get(REFRESH_COOKIE)?.value;
      await logoutRefreshToken(rawRefreshToken);
      const response = withNoStore(ok({ loggedOut: true }));
      clearAuthCookiesOnResponse(response);
      return response;
    },
    { route: "/api/auth/logout", rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "auth:logout" } },
  );
}
