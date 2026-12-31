import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteSupabaseObject,
  downloadSupabaseObject,
  encodeStorageKey,
  presignSupabaseImageUpload,
  supabasePublicObjectUrl,
  uploadSupabaseObject,
  type SupabaseStorageConfig,
} from "@/lib/storage/supabase";

const CONFIG: SupabaseStorageConfig = {
  url: "https://demo-project.supabase.co/",
  serviceRoleKey: "service-role-secret",
  bucket: "shopgrade-media",
};

const ORIGINAL_ENV = process.env;

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.resetModules();
});

describe("Supabase storage URL helpers", () => {
  it("encodes key segments without touching slashes", () => {
    expect(encodeStorageKey("products/p-1/cool shirt.webp")).toBe(
      "products/p-1/cool%20shirt.webp",
    );
    expect(encodeStorageKey("/products/p-1/a#b.png")).toBe("products/p-1/a%23b.png");
  });

  it("builds public bucket URLs with and without a custom media base", () => {
    expect(supabasePublicObjectUrl(CONFIG, "products/p-1/w1280.webp")).toBe(
      "https://demo-project.supabase.co/storage/v1/object/public/shopgrade-media/products/p-1/w1280.webp",
    );
    expect(
      supabasePublicObjectUrl(
        { ...CONFIG, publicBaseUrl: "https://cdn.shopgrade.example/media/" },
        "products/p-1/w1280.webp",
      ),
    ).toBe("https://cdn.shopgrade.example/media/products/p-1/w1280.webp");
  });

  it("reads configuration only when URL, service role key and bucket are all present", async () => {
    process.env = {
      ...ORIGINAL_ENV,
      SUPABASE_URL: "https://demo-project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
      SUPABASE_STORAGE_BUCKET: "shopgrade-media",
    };
    vi.resetModules();
    const envModule = await import("@/lib/env");
    const storageModule = await import("@/lib/storage/supabase");
    expect(envModule.isSupabaseConfigured()).toBe(true);
    expect(storageModule.supabaseStorageConfig()).toEqual({
      url: "https://demo-project.supabase.co",
      serviceRoleKey: "service-role-secret",
      bucket: "shopgrade-media",
      publicBaseUrl: undefined,
    });

    process.env = { ...ORIGINAL_ENV, SUPABASE_URL: "https://demo-project.supabase.co" };
    vi.resetModules();
    const partialEnv = await import("@/lib/env");
    const partialStorage = await import("@/lib/storage/supabase");
    expect(partialEnv.isSupabaseConfigured()).toBe(false);
    expect(partialStorage.supabaseStorageConfig()).toBeNull();
  });
});

describe("Supabase object operations", () => {
  it("uploads objects through the Storage REST API with the service-role key", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ Key: "shopgrade-media/products/p-1/a.webp" }));
    const result = await uploadSupabaseObject(
      {
        key: "products/p-1/a.webp",
        body: Buffer.from("image-bytes"),
        contentType: "image/webp",
        upsert: true,
      },
      { config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    expect(result).toEqual({
      key: "products/p-1/a.webp",
      url: "https://demo-project.supabase.co/storage/v1/object/public/shopgrade-media/products/p-1/a.webp",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://demo-project.supabase.co/storage/v1/object/shopgrade-media/products/p-1/a.webp",
    );
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      apikey: "service-role-secret",
      authorization: "Bearer service-role-secret",
      "content-type": "image/webp",
      "cache-control": "public, max-age=31536000, immutable",
      "x-upsert": "true",
    });
    expect(Buffer.isBuffer(init.body)).toBe(true);
  });

  it("surfaces upload failures as a 502 ApiError", async () => {
    const fetchImpl = vi.fn(async () => new Response("bucket missing", { status: 404 }));
    await expect(
      uploadSupabaseObject(
        { key: "products/p-1/a.webp", body: Buffer.from("x"), contentType: "image/webp" },
        { config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch },
      ),
    ).rejects.toMatchObject({ status: 502, code: "SUPABASE_UPLOAD_FAILED" });
  });

  it("downloads objects and enforces the maximum size", async () => {
    const okFetch = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "content-type": "image/webp", "content-length": "4" },
        }),
    );
    const result = await downloadSupabaseObject("products/p-1/a.webp", {
      config: CONFIG,
      fetchImpl: okFetch as unknown as typeof fetch,
    });
    expect(result.buffer.equals(Buffer.from([1, 2, 3, 4]))).toBe(true);
    expect(result.contentType).toBe("image/webp");
    const [url, init] = okFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://demo-project.supabase.co/storage/v1/object/shopgrade-media/products/p-1/a.webp",
    );
    expect(init.method).toBe("GET");

    const hugeFetch = vi.fn(
      async () =>
        new Response("x", {
          status: 200,
          headers: { "content-length": String(25 * 1024 * 1024) },
        }),
    );
    await expect(
      downloadSupabaseObject("products/p-1/a.webp", {
        config: CONFIG,
        fetchImpl: hugeFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("deletes objects and tolerates already-missing objects", async () => {
    const deleteFetch = vi.fn(async () => new Response(null, { status: 200 }));
    await deleteSupabaseObject("products/p-1/a.webp", {
      config: CONFIG,
      fetchImpl: deleteFetch as unknown as typeof fetch,
    });
    const [url, init] = deleteFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://demo-project.supabase.co/storage/v1/object/shopgrade-media");
    expect(init.method).toBe("DELETE");
    expect(JSON.parse(String(init.body))).toEqual({ prefixes: ["products/p-1/a.webp"] });

    const missingFetch = vi.fn(async () => new Response(null, { status: 404 }));
    await expect(
      deleteSupabaseObject("products/p-1/a.webp", {
        config: CONFIG,
        fetchImpl: missingFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();

    const failingFetch = vi.fn(async () => new Response("nope", { status: 500 }));
    await expect(
      deleteSupabaseObject("products/p-1/a.webp", {
        config: CONFIG,
        fetchImpl: failingFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 502, code: "SUPABASE_DELETE_FAILED" });
  });
});

describe("Supabase signed upload URLs", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("creates a signed upload URL for product images", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const keyPath = String(input).split("/object/upload/sign/")[1] ?? "";
      return jsonResponse({ url: `/object/upload/sign/${keyPath}?token=abc` });
    });
    const upload = await presignSupabaseImageUpload(
      { productId: "p-1", contentType: "image/webp", size: 1024 },
      { config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(upload.key).toMatch(/^products\/p-1\/[0-9a-f-]{36}\.webp$/);
    expect(upload.expiresInSeconds).toBe(120);
    expect(upload.headers).toMatchObject({ "Content-Type": "image/webp", "x-upsert": "false" });
    expect(upload.uploadUrl).toBe(
      `https://demo-project.supabase.co/storage/v1/object/upload/sign/shopgrade-media/${upload.key}?token=abc`,
    );
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `https://demo-project.supabase.co/storage/v1/object/upload/sign/shopgrade-media/${upload.key}`,
    );
    expect(init.method).toBe("POST");
  });

  it("supports absolute URLs, token-only payloads and rejects invalid payloads", async () => {
    const absolute = await presignSupabaseImageUpload(
      { productId: "p-1", contentType: "image/png", size: 10 },
      {
        config: CONFIG,
        fetchImpl: vi.fn(async () =>
          jsonResponse({ url: "https://upload.example/signed?token=xyz" }),
        ) as unknown as typeof fetch,
      },
    );
    expect(absolute.uploadUrl).toBe("https://upload.example/signed?token=xyz");
    expect(absolute.key.endsWith(".png")).toBe(true);

    const tokenOnly = await presignSupabaseImageUpload(
      { productId: "p-1", contentType: "image/jpeg", size: 10 },
      {
        config: CONFIG,
        fetchImpl: vi.fn(async () => jsonResponse({ token: "tok en" })) as unknown as typeof fetch,
      },
    );
    expect(tokenOnly.uploadUrl).toBe(
      `https://demo-project.supabase.co/storage/v1/object/upload/sign/shopgrade-media/${tokenOnly.key}?token=tok%20en`,
    );

    await expect(
      presignSupabaseImageUpload(
        { productId: "p-1", contentType: "image/avif", size: 10 },
        {
          config: CONFIG,
          fetchImpl: vi.fn(async () => jsonResponse({ nope: true })) as unknown as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({ status: 502, code: "SUPABASE_PRESIGN_FAILED" });

    const rejected = vi.fn(async () => new Response("denied", { status: 403 }));
    await expect(
      presignSupabaseImageUpload(
        { productId: "p-1", contentType: "image/webp", size: 10 },
        { config: CONFIG, fetchImpl: rejected as unknown as typeof fetch },
      ),
    ).rejects.toMatchObject({ status: 502, code: "SUPABASE_PRESIGN_FAILED" });
    await expect(
      presignSupabaseImageUpload(
        { productId: "bad/id", contentType: "image/webp", size: 10 },
        { config: CONFIG, fetchImpl: rejected as unknown as typeof fetch },
      ),
    ).rejects.toMatchObject({ status: 400, code: "BAD_REQUEST" });
  });
});
