import { afterEach, describe, expect, it, vi } from "vitest";
import { getAuthSecret, resetEnvCache } from "@/lib/env";

afterEach(() => { vi.unstubAllEnvs(); resetEnvCache(); });

describe("auth secret configuration", () => {
  it("uses a process-local cryptographically random fallback only in development or tests", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AUTH_SECRET", "");
    resetEnvCache();
    const secret = getAuthSecret();
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
    expect(getAuthSecret()).toBe(secret);
  });
  it("requires a configured secret in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "");
    resetEnvCache();
    expect(() => getAuthSecret()).toThrow("must be set in production");
  });
  it("rejects an example value rather than signing predictable tokens", () => {
    vi.stubEnv("AUTH_SECRET", "replace-with-a-random-secret-of-at-least-32-characters");
    resetEnvCache();
    expect(() => getAuthSecret()).toThrow("unique randomly generated");
  });
});
