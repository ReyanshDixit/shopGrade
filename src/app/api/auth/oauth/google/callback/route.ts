import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { withApi } from "@/lib/http";
import { getEnv, isGoogleOAuthConfigured } from "@/lib/env";
import {
  exchangeGoogleCode,
  fetchGoogleProfile,
  sanitizeNextPath,
} from "@/lib/auth/oauth";
import { verifyOAuthState } from "@/lib/auth/tokens";
import {
  OAUTH_STATE_COOKIE,
  applyAuthCookies,
  clearCartCookieOnResponse,
  getCartToken,
} from "@/lib/auth/session";
import { loginWithOAuth } from "@/lib/services/auth-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const appUrl = getEnv().APP_URL;
      const redirectTo = (path: string) => NextResponse.redirect(new URL(path, appUrl));
      if (!isGoogleOAuthConfigured()) {
        return redirectTo("/login?error=oauth_unavailable");
      }
      const url = new URL(request.url);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const oauthError = url.searchParams.get("error");
      const store = await cookies();
      const rawCookie = store.get(OAUTH_STATE_COOKIE)?.value;

      const clearState = (response: NextResponse) => {
        response.cookies.set(OAUTH_STATE_COOKIE, "", {
          httpOnly: true,
          sameSite: "lax",
          secure: getEnv().NODE_ENV === "production",
          path: "/api/auth/oauth/google",
          maxAge: 0,
        });
        return response;
      };

      if (oauthError || !code || !state || !rawCookie) {
        return clearState(redirectTo("/login?error=oauth_cancelled"));
      }
      const saved = await verifyOAuthState(rawCookie);
      if (!saved || saved.state !== state) {
        return clearState(redirectTo("/login?error=oauth_state"));
      }

      try {
        const accessToken = await exchangeGoogleCode(code, saved.codeVerifier);
        const profile = await fetchGoogleProfile(accessToken);
        const guestToken = await getCartToken();
        const result = await loginWithOAuth({ profile, guestToken, ip });
        const destination = sanitizeNextPath(saved.next, "/account");
        const response = clearState(redirectTo(destination));
        applyAuthCookies(response, result.tokens);
        if (guestToken) clearCartCookieOnResponse(response);
        log.info({ userId: result.user.id, provider: "google" }, "oauth login completed");
        return response;
      } catch (error) {
        log.warn(
          { err: error instanceof Error ? error.message : String(error) },
          "google oauth callback failed",
        );
        return clearState(redirectTo("/login?error=oauth_failed"));
      }
    },
    { route: "/api/auth/oauth/google/callback" },
  );
}
