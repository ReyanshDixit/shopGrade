import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApi } from "@/lib/http";
import { serviceUnavailable } from "@/lib/errors";
import { getEnv, isGoogleOAuthConfigured } from "@/lib/env";
import { generateOpaqueToken } from "@/lib/crypto";
import { buildGoogleAuthUrl, createPkcePair, sanitizeNextPath } from "@/lib/auth/oauth";
import { signOAuthState } from "@/lib/auth/tokens";
import { OAUTH_STATE_COOKIE } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      if (!isGoogleOAuthConfigured()) {
        throw serviceUnavailable("Google sign-in is not configured");
      }
      const next = sanitizeNextPath(new URL(request.url).searchParams.get("next"), "/account");
      const state = generateOpaqueToken(24);
      const { verifier, challenge } = createPkcePair();
      const cookieValue = await signOAuthState({
        state,
        codeVerifier: verifier,
        next,
      });
      const response = NextResponse.redirect(buildGoogleAuthUrl(state, challenge));
      response.cookies.set(OAUTH_STATE_COOKIE, cookieValue, {
        httpOnly: true,
        sameSite: "lax",
        secure: getEnv().NODE_ENV === "production",
        path: "/api/auth/oauth/google",
        maxAge: 600,
      });
      return response;
    },
    { route: "/api/auth/oauth/google" },
  );
}
