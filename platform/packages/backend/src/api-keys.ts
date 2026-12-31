import { createHash, randomBytes } from "node:crypto";

export const API_KEY_PREFIX = "sgk_";
export const API_KEY_HEADER = "x-api-key";

/** Raw keys are `sgk_` followed by 32 base64url characters (192 bits). */
export const API_KEY_PATTERN = /^sgk_[A-Za-z0-9_-]{16,120}$/;

export interface GeneratedApiKey {
  raw: string;
  /** Non-secret display prefix derived from the raw key. */
  prefix: string;
  /** SHA-256 hex digest persisted in the repository. */
  hash: string;
}

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export function isApiKeyFormat(raw: string): boolean {
  return API_KEY_PATTERN.test(raw);
}

export function generateApiKey(): GeneratedApiKey {
  const raw = `${API_KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
  return {
    raw,
    prefix: raw.slice(0, 12),
    hash: hashApiKey(raw),
  };
}
