import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { forbidden, unauthorized } from "@/lib/errors";
import { verifyAccessToken } from "@/lib/auth/tokens";
import type { AppRole, SessionUser, TokenPair } from "@/lib/auth/types";

export const ACCESS_COOKIE = "sg_access";
export const REFRESH_COOKIE = "sg_refresh";
export const CART_COOKIE = "sg_cart";
export const OAUTH_STATE_COOKIE = "sg_oauth";
export const CART_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function secureCookies(): boolean {
  return process.env.NODE_ENV === "production";
}

function baseCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: secureCookies(),
    path: "/",
  };
}

export function applyAuthCookies(response: NextResponse, tokens: TokenPair): void {
  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, {
    ...baseCookieOptions(),
    maxAge: tokens.accessTokenMaxAgeSeconds,
  });
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseCookieOptions(),
    path: "/api/auth",
    maxAge: tokens.refreshTokenMaxAgeSeconds,
  });
}

export function clearAuthCookiesOnResponse(response: NextResponse): void {
  response.cookies.set(ACCESS_COOKIE, "", { ...baseCookieOptions(), maxAge: 0 });
  response.cookies.set(REFRESH_COOKIE, "", {
    ...baseCookieOptions(),
    path: "/api/auth",
    maxAge: 0,
  });
}

export async function setAuthCookies(tokens: TokenPair): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, tokens.accessToken, {
    ...baseCookieOptions(),
    maxAge: tokens.accessTokenMaxAgeSeconds,
  });
  store.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseCookieOptions(),
    path: "/api/auth",
    maxAge: tokens.refreshTokenMaxAgeSeconds,
  });
}

export async function clearAuthCookies(): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, "", { ...baseCookieOptions(), maxAge: 0 });
  store.set(REFRESH_COOKIE, "", {
    ...baseCookieOptions(),
    path: "/api/auth",
    maxAge: 0,
  });
}

export function applyCartCookie(response: NextResponse, token: string): void {
  response.cookies.set(CART_COOKIE, token, {
    ...baseCookieOptions(),
    maxAge: CART_COOKIE_MAX_AGE_SECONDS,
  });
}

export function clearCartCookieOnResponse(response: NextResponse): void {
  response.cookies.set(CART_COOKIE, "", { ...baseCookieOptions(), maxAge: 0 });
}

export async function setCartCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(CART_COOKIE, token, {
    ...baseCookieOptions(),
    maxAge: CART_COOKIE_MAX_AGE_SECONDS,
  });
}

export async function clearCartCookie(): Promise<void> {
  const store = await cookies();
  store.set(CART_COOKIE, "", { ...baseCookieOptions(), maxAge: 0 });
}

export async function getCartToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(CART_COOKIE)?.value ?? null;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  const claims = await verifyAccessToken(token);
  if (!claims) return null;
  try {
    const user = await db().user.findUnique({
      where: { id: claims.id },
      select: { id: true, email: true, name: true, role: true, isActive: true },
    });
    if (!user?.isActive) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as AppRole,
    };
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  return user;
}

export async function requireRole(allowed: readonly AppRole[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!allowed.includes(user.role)) throw forbidden();
  return user;
}

export async function requirePageUser(nextPath = "/account"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  return user;
}

export async function requirePageRole(
  allowed: readonly AppRole[],
  nextPath = "/admin",
): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  if (!allowed.includes(user.role)) {
    redirect("/?error=forbidden");
  }
  return user;
}

export async function getClientIp(): Promise<string> {
  const headerStore = await headers();
  const forwarded = headerStore.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headerStore.get("x-real-ip") ?? "unknown";
}
