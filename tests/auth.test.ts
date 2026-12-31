import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { signAccessToken, verifyAccessToken } from "@/lib/auth/tokens";
import { sanitizeNextPath } from "@/lib/auth/oauth";
import { GoogleIdTokenError, verifyGoogleIdToken } from "@/lib/auth/google-token";
import { generateOpaqueToken, sha256Hex, stableRequestHash } from "@/lib/crypto";
import { resetEnvCache } from "@/lib/env";

const TEST_SECRET = "unit-test-secret-that-is-long-enough-for-validation-0001";

beforeAll(() => {
  process.env.AUTH_SECRET = TEST_SECRET;
  delete process.env.REDIS_URL;
  resetEnvCache();
});

describe("password hashing", () => {
  it("produces an argon2id hash that verifies the original password", async () => {
    const hash = await hashPassword("ShopGrade#2026");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "ShopGrade#2026")).toBe(true);
  });

  it("rejects wrong passwords and malformed hashes without throwing", async () => {
    const hash = await hashPassword("ShopGrade#2026");
    expect(await verifyPassword(hash, "shopgrade#2026")).toBe(false);
    expect(await verifyPassword("not-a-hash", "ShopGrade#2026")).toBe(false);
  });
});

describe("access tokens", () => {
  it("round-trips a signed access token", async () => {
    const token = await signAccessToken({
      id: "user_123",
      email: "customer@shopgrade.local",
      name: "Rohan Sharma",
      role: "CUSTOMER",
      emailVerified: true,
    });
    const claims = await verifyAccessToken(token);
    expect(claims).toMatchObject({
      id: "user_123",
      email: "customer@shopgrade.local",
      name: "Rohan Sharma",
      role: "CUSTOMER",
    });
  });

  it("rejects tampered or expired tokens", async () => {
    const token = await signAccessToken(
      { id: "user_123", email: "a@b.co", name: "A", role: "ADMIN", emailVerified: false },
      60,
    );
    const [header, payload, signature] = token.split(".");
    const tampered = `${header}.${payload}.${signature.slice(0, -2)}xx`;
    expect(await verifyAccessToken(tampered)).toBeNull();

    const expired = await signAccessToken(
      { id: "user_123", email: "a@b.co", name: "A", role: "ADMIN", emailVerified: false },
      -10,
    );
    expect(await verifyAccessToken(expired)).toBeNull();
  });

});

describe("sanitizeNextPath", () => {
  it("allows same-origin absolute paths and blocks open redirects", () => {
    expect(sanitizeNextPath("/dashboard")).toBe("/dashboard");
    expect(sanitizeNextPath("/account?tab=orders")).toBe("/account?tab=orders");
    expect(sanitizeNextPath("https://evil.example")).toBe("/");
    expect(sanitizeNextPath("//evil.example")).toBe("/");
    expect(sanitizeNextPath("/\\evil.example")).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
    expect(sanitizeNextPath("dashboard")).toBe("/");
  });
});

describe("Google ID token verification", () => {
  const audience = "shopgrade-test.apps.googleusercontent.com";
  const now = 1_800_000_000;

  async function setup() {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-key";
    jwk.alg = "RS256";
    jwk.use = "sig";
    const jwks = createLocalJWKSet({ keys: [jwk] });
    const sign = (claims: Record<string, unknown>, options?: { iss?: string; aud?: string; exp?: number }) =>
      new SignJWT({
        email: "shopper@example.com",
        email_verified: true,
        name: "Shopper",
        ...claims,
      })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer(options?.iss ?? "https://accounts.google.com")
        .setAudience(options?.aud ?? audience)
        .setSubject(typeof claims.sub === "string" ? claims.sub : "google-sub-123")
        .setIssuedAt(now - 60)
        .setExpirationTime(options?.exp ?? now + 3600)
        .sign(privateKey);
    return { jwks, sign };
  }

  it("accepts a valid Google ID token and normalizes claims", async () => {
    const { jwks, sign } = await setup();
    const claims = await verifyGoogleIdToken(await sign({}), { audience, jwks, now });
    expect(claims).toMatchObject({
      sub: "google-sub-123",
      email: "shopper@example.com",
      emailVerified: true,
      name: "Shopper",
    });
  });

  it("rejects wrong audience, issuer, expiry and signature", async () => {
    const { jwks, sign } = await setup();
    await expect(
      verifyGoogleIdToken(await sign({}, { aud: "other-client" }), { audience, jwks, now }),
    ).rejects.toBeInstanceOf(GoogleIdTokenError);
    await expect(
      verifyGoogleIdToken(await sign({}, { iss: "https://evil.example" }), { audience, jwks, now }),
    ).rejects.toBeInstanceOf(GoogleIdTokenError);
    await expect(
      verifyGoogleIdToken(await sign({}, { exp: now - 120 }), { audience, jwks, now }),
    ).rejects.toBeInstanceOf(GoogleIdTokenError);
    await expect(
      verifyGoogleIdToken(await sign({}), { audience, jwks: createLocalJWKSet({ keys: [] }), now }),
    ).rejects.toBeInstanceOf(GoogleIdTokenError);
    await expect(
      verifyGoogleIdToken("not-a-jwt", { audience, jwks, now }),
    ).rejects.toBeInstanceOf(GoogleIdTokenError);
  });

  it("surfaces unverified Google email as emailVerified false", async () => {
    const { jwks, sign } = await setup();
    const claims = await verifyGoogleIdToken(await sign({ email_verified: false }), {
      audience,
      jwks,
      now,
    });
    expect(claims.emailVerified).toBe(false);
  });
});

describe("crypto utilities", () => {
  it("generates URL-safe opaque tokens and stable hashes", () => {
    const token = generateOpaqueToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(generateOpaqueToken(32)).not.toBe(token);
    expect(sha256Hex("abc")).toHaveLength(64);
    expect(sha256Hex("abc")).toBe(sha256Hex("abc"));
  });

  it("hashes request payloads independent of key order", () => {
    const a = stableRequestHash({ b: 2, a: 1, nested: { y: 1, x: 2 } });
    const b = stableRequestHash({ nested: { x: 2, y: 1 }, a: 1, b: 2 });
    expect(a).toBe(b);
    expect(a).not.toBe(stableRequestHash({ a: 1, b: 3, nested: { x: 2, y: 1 } }));
  });
});
