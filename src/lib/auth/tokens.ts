import { SignJWT, jwtVerify } from "jose";
import { getAuthSecret, getEnv } from "@/lib/env";
import { APP_ROLES, type AccessTokenInput, type AppRole } from "@/lib/auth/types";

const ISSUER = "shopgrade";
const AUDIENCE = "shopgrade-web";

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getAuthSecret());
}

export async function signAccessToken(
  input: AccessTokenInput,
  ttlSeconds?: number,
): Promise<string> {
  const env = getEnv();
  const ttl = ttlSeconds ?? env.ACCESS_TOKEN_TTL_SECONDS;
  return new SignJWT({
    email: input.email,
    name: input.name,
    role: input.role,
    typ: "access",
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(input.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(secretKey());
}

export async function verifyAccessToken(
  token: string,
): Promise<AccessTokenInput | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      issuer: ISSUER,
      audience: AUDIENCE,
      clockTolerance: 5,
      algorithms: ["HS256"],
    });
    if (
      payload.typ !== "access" ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      typeof payload.role !== "string" ||
      !APP_ROLES.includes(payload.role as AppRole)
    ) {
      return null;
    }
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role as AppRole,
      emailVerified: false,
    };
  } catch {
    return null;
  }
}

export function accessTokenTtlSeconds(): number {
  return getEnv().ACCESS_TOKEN_TTL_SECONDS;
}

export function refreshTokenTtlSeconds(): number {
  return getEnv().REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;
}

