import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;
const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

const remoteGoogleJwks = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));

export interface GoogleIdTokenClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

export class GoogleIdTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleIdTokenError";
  }
}

export interface VerifyGoogleIdTokenOptions {
  /** Expected `aud` claim (the Google OAuth client id). */
  audience: string;
  /** Injectable key resolver for tests; defaults to Google's JWKS. */
  jwks?: JWTVerifyGetKey;
  /** Injectable clock (seconds since epoch) for tests. */
  now?: number;
}

/**
 * Verifies a Google ID token on the server:
 *  - RS256 signature against Google's JWKS
 *  - issuer is accounts.google.com
 *  - audience matches GOOGLE_CLIENT_ID
 *  - expires / issued-at are valid
 * Returns normalized claims; throws GoogleIdTokenError on any problem.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  options: VerifyGoogleIdTokenOptions,
): Promise<GoogleIdTokenClaims> {
  if (!idToken || typeof idToken !== "string") {
    throw new GoogleIdTokenError("Missing Google ID token");
  }
  if (!options.audience) {
    throw new GoogleIdTokenError("Google client id is not configured");
  }
  try {
    const { payload } = await jwtVerify(idToken, options.jwks ?? remoteGoogleJwks, {
      issuer: [...GOOGLE_ISSUERS],
      audience: options.audience,
      algorithms: ["RS256"],
      clockTolerance: 5,
      currentDate: options.now ? new Date(options.now * 1000) : undefined,
    });
    if (typeof payload.sub !== "string" || !payload.sub) {
      throw new GoogleIdTokenError("Google ID token is missing a subject");
    }
    if (typeof payload.email !== "string" || !payload.email.includes("@")) {
      throw new GoogleIdTokenError("Google ID token is missing an email");
    }
    const emailVerified = payload.email_verified === true || payload.email_verified === "true";
    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified,
      name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : null,
      picture: typeof payload.picture === "string" ? payload.picture : null,
    };
  } catch (error) {
    if (error instanceof GoogleIdTokenError) throw error;
    throw new GoogleIdTokenError(
      `Google ID token verification failed: ${error instanceof Error ? error.message : "invalid token"}`,
    );
  }
}
