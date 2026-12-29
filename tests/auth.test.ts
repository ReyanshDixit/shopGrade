import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  signAccessToken,
  signOAuthState,
  verifyAccessToken,
  verifyOAuthState,
} from "@/lib/auth/tokens";
import { createPkcePair, sanitizeNextPath } from "@/lib/auth/oauth";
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

  it("does not accept an OAuth state token as an access token", async () => {
    const stateToken = await signOAuthState({ state: "s", codeVerifier: "v", next: "/account" });
    expect(await verifyAccessToken(stateToken)).toBeNull();
  });
});

describe("OAuth state and PKCE", () => {
  it("round-trips signed OAuth state", async () => {
    const signed = await signOAuthState({
      state: "state-abc",
      codeVerifier: "verifier-xyz",
      next: "/checkout",
    });
    const verified = await verifyOAuthState(signed);
    expect(verified).toEqual({
      state: "state-abc",
      codeVerifier: "verifier-xyz",
      next: "/checkout",
    });
    expect(await verifyOAuthState(`${signed}tamper`)).toBeNull();
  });

  it("derives the PKCE S256 challenge from the verifier", () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const second = createPkcePair();
    expect(second.verifier).not.toBe(verifier);
  });

  it("sanitises redirect targets against open redirects", () => {
    expect(sanitizeNextPath("/checkout", "/account")).toBe("/checkout");
    expect(sanitizeNextPath("//evil.example", "/account")).toBe("/account");
    expect(sanitizeNextPath("https://evil.example", "/account")).toBe("/account");
    expect(sanitizeNextPath("/\\evil", "/account")).toBe("/account");
    expect(sanitizeNextPath(undefined, "/account")).toBe("/account");
    expect(sanitizeNextPath(`/${"a".repeat(250)}`, "/account")).toBe("/account");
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
