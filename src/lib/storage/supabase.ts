import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { ApiError, serviceUnavailable } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  buildProductImageKey,
  type AllowedImageType,
  type PresignedUpload,
} from "@/lib/storage/common";

/**
 * Optional Supabase Storage adapter.
 *
 * ShopGrade keeps local Postgres + S3-compatible storage as the default. When
 * SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_STORAGE_BUCKET are set,
 * admin media uploads and image processing use Supabase Storage through its
 * Storage REST API instead. No Supabase SDK is required.
 */
export interface SupabaseStorageConfig {
  /** Project origin, for example https://abcdefgh.supabase.co */
  url: string;
  /** Service-role key. Server-side only: never expose this to the browser. */
  serviceRoleKey: string;
  bucket: string;
  /** Optional CDN/custom domain mapped to the bucket's public path. */
  publicBaseUrl?: string;
}

export interface SupabaseStorageOptions {
  fetchImpl?: typeof fetch;
  config?: SupabaseStorageConfig;
  timeoutMs?: number;
}

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;

function trimSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

/** Reads the Supabase storage configuration from env when all required values exist. */
export function supabaseStorageConfig(): SupabaseStorageConfig | null {
  if (!isSupabaseConfigured()) return null;
  const env = getEnv();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_STORAGE_BUCKET) {
    return null;
  }
  return {
    url: trimSlashes(env.SUPABASE_URL),
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: env.SUPABASE_STORAGE_BUCKET,
    publicBaseUrl: env.SUPABASE_MEDIA_PUBLIC_BASE_URL
      ? trimSlashes(env.SUPABASE_MEDIA_PUBLIC_BASE_URL)
      : undefined,
  };
}

function resolveConfig(options?: SupabaseStorageOptions): SupabaseStorageConfig {
  const config = options?.config ?? supabaseStorageConfig();
  if (!config) throw serviceUnavailable("Supabase storage is not configured");
  return {
    url: trimSlashes(config.url),
    serviceRoleKey: config.serviceRoleKey,
    bucket: config.bucket,
    publicBaseUrl: config.publicBaseUrl ? trimSlashes(config.publicBaseUrl) : undefined,
  };
}

/** URL-encodes each path segment of an object key without touching slashes. */
export function encodeStorageKey(key: string): string {
  return key
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/** Public URL for an object: custom media base if set, otherwise Supabase's public bucket URL. */
export function supabasePublicObjectUrl(
  config: Pick<SupabaseStorageConfig, "url" | "bucket" | "publicBaseUrl">,
  key: string,
): string {
  const encodedKey = encodeStorageKey(key);
  if (config.publicBaseUrl) return `${trimSlashes(config.publicBaseUrl)}/${encodedKey}`;
  const base = trimSlashes(config.url);
  return `${base}/storage/v1/object/public/${encodeURIComponent(config.bucket)}/${encodedKey}`;
}

function authHeaders(config: SupabaseStorageConfig): Record<string, string> {
  return {
    apikey: config.serviceRoleKey,
    authorization: `Bearer ${config.serviceRoleKey}`,
  };
}

async function storageFetch(
  url: string,
  init: RequestInit,
  options?: SupabaseStorageOptions,
): Promise<Response> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new ApiError(502, "SUPABASE_UNAVAILABLE", "No fetch implementation available");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "Supabase storage request failed",
    );
    throw new ApiError(
      502,
      "SUPABASE_UNAVAILABLE",
      "Supabase storage request failed",
      { cause: error },
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 200);
  } catch {
    return "";
  }
}

export interface UploadSupabaseObjectInput {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  cacheControl?: string;
  upsert?: boolean;
}

/** Uploads (or replaces) an object using the Storage REST API. */
export async function uploadSupabaseObject(
  input: UploadSupabaseObjectInput,
  options?: SupabaseStorageOptions,
): Promise<{ key: string; url: string }> {
  const config = resolveConfig(options);
  const url = `${config.url}/storage/v1/object/${encodeURIComponent(config.bucket)}/${encodeStorageKey(input.key)}`;
  const response = await storageFetch(
    url,
    {
      method: "POST",
      headers: {
        ...authHeaders(config),
        "content-type": input.contentType,
        "cache-control": input.cacheControl ?? "public, max-age=31536000, immutable",
        "x-upsert": input.upsert ? "true" : "false",
      },
      body: input.body as unknown as BodyInit,
    },
    options,
  );
  if (!response.ok) {
    const detail = await readErrorDetail(response);
    logger.warn({ status: response.status, key: input.key }, "Supabase upload failed");
    throw new ApiError(
      502,
      "SUPABASE_UPLOAD_FAILED",
      `Supabase storage upload failed (status ${response.status})${detail ? `: ${detail}` : ""}`,
    );
  }
  return { key: input.key, url: supabasePublicObjectUrl(config, input.key) };
}

/** Downloads an object's bytes with the service-role key (works for private buckets too). */
export async function downloadSupabaseObject(
  key: string,
  options?: SupabaseStorageOptions,
): Promise<{ buffer: Buffer; contentType: string | undefined }> {
  const config = resolveConfig(options);
  const url = `${config.url}/storage/v1/object/${encodeURIComponent(config.bucket)}/${encodeStorageKey(key)}`;
  const response = await storageFetch(
    url,
    { method: "GET", headers: authHeaders(config) },
    options,
  );
  if (!response.ok) {
    await readErrorDetail(response);
    throw new ApiError(
      502,
      "SUPABASE_DOWNLOAD_FAILED",
      `Supabase storage download failed (status ${response.status})`,
    );
  }
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_DOWNLOAD_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Stored object exceeds maximum download size");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Stored object exceeds maximum download size");
  }
  return {
    buffer: bytes,
    contentType: response.headers.get("content-type") ?? undefined,
  };
}

/** Deletes one object. Missing objects are treated as already deleted. */
export async function deleteSupabaseObject(
  key: string,
  options?: SupabaseStorageOptions,
): Promise<void> {
  const config = resolveConfig(options);
  const url = `${config.url}/storage/v1/object/${encodeURIComponent(config.bucket)}`;
  const response = await storageFetch(
    url,
    {
      method: "DELETE",
      headers: {
        ...authHeaders(config),
        "content-type": "application/json",
      },
      body: JSON.stringify({ prefixes: [key] }),
    },
    options,
  );
  if (!response.ok && response.status !== 404) {
    const detail = await readErrorDetail(response);
    throw new ApiError(
      502,
      "SUPABASE_DELETE_FAILED",
      `Supabase storage delete failed (status ${response.status})${detail ? `: ${detail}` : ""}`,
    );
  }
}

function resolveSignedUploadUrl(
  config: SupabaseStorageConfig,
  key: string,
  payload: unknown,
): string {
  if (!payload || typeof payload !== "object") {
    throw new ApiError(
      502,
      "SUPABASE_PRESIGN_FAILED",
      "Supabase returned an invalid signed upload response",
    );
  }
  const record = payload as { url?: unknown; token?: unknown };
  const relative = typeof record.url === "string" ? record.url : null;
  if (relative) {
    if (/^https?:\/\//i.test(relative)) return relative;
    if (relative.startsWith("/storage/v1/")) return `${config.url}${relative}`;
    const path = relative.startsWith("/") ? relative : `/${relative}`;
    return `${config.url}/storage/v1${path}`;
  }
  if (typeof record.token === "string" && record.token.length > 0) {
    return `${config.url}/storage/v1/object/upload/sign/${encodeURIComponent(config.bucket)}/${encodeStorageKey(key)}?token=${encodeURIComponent(record.token)}`;
  }
  throw new ApiError(
    502,
    "SUPABASE_PRESIGN_FAILED",
    "Supabase returned an invalid signed upload response",
  );
}

/**
 * Creates a short-lived signed upload URL so the admin dashboard can PUT an
 * image directly to Supabase Storage without exposing the service-role key.
 */
export async function presignSupabaseImageUpload(
  input: { productId: string; contentType: AllowedImageType; size: number },
  options?: SupabaseStorageOptions,
): Promise<PresignedUpload> {
  const config = resolveConfig(options);
  const key = buildProductImageKey(input.productId, input.contentType);
  const encodedKey = encodeStorageKey(key);
  const url = `${config.url}/storage/v1/object/upload/sign/${encodeURIComponent(config.bucket)}/${encodedKey}`;
  const response = await storageFetch(
    url,
    { method: "POST", headers: authHeaders(config) },
    options,
  );
  if (!response.ok) {
    const detail = await readErrorDetail(response);
    logger.warn({ status: response.status, key }, "Supabase signed upload URL failed");
    throw new ApiError(
      502,
      "SUPABASE_PRESIGN_FAILED",
      `Supabase storage could not create an upload URL (status ${response.status})${detail ? `: ${detail}` : ""}`,
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  const uploadUrl = resolveSignedUploadUrl(config, key, payload);
  return {
    uploadUrl,
    key,
    expiresInSeconds: 120,
    headers: {
      "Content-Type": input.contentType,
      "x-upsert": "false",
    },
  };
}
