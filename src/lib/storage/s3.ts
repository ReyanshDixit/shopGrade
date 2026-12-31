import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv, isS3Configured, isSupabaseConfigured } from "@/lib/env";
import { serviceUnavailable } from "@/lib/errors";
import {
  ALLOWED_IMAGE_TYPES,
  buildProductImageKey,
  type AllowedImageType,
  type PresignedUpload,
} from "@/lib/storage/common";
import {
  downloadSupabaseObject,
  presignSupabaseImageUpload,
  supabasePublicObjectUrl,
  supabaseStorageConfig,
  uploadSupabaseObject,
} from "@/lib/storage/supabase";

export {
  ALLOWED_IMAGE_TYPES,
  buildProductImageKey,
  type AllowedImageType,
  type PresignedUpload,
};

let s3Client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (!isS3Configured()) {
    throw serviceUnavailable("Media storage is not configured");
  }
  if (!s3Client) {
    const env = getEnv();
    s3Client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
      },
    });
  }
  return s3Client;
}

/**
 * Public URL for a stored media object. Uses an explicit CDN prefix when set,
 * then the optional Supabase adapter, then the S3-compatible public base URL.
 */
export function publicObjectUrl(key: string): string {
  const env = getEnv();
  if (env.CDN_URL_PREFIX) {
    return `${env.CDN_URL_PREFIX.replace(/\/$/, "")}/${key}`;
  }
  if (isSupabaseConfigured()) {
    const config = supabaseStorageConfig();
    if (config) return supabasePublicObjectUrl(config, key);
  }
  const prefix = (env.S3_PUBLIC_BASE_URL ?? "").replace(/\/$/, "");
  return `${prefix}/${key}`;
}

export async function presignProductImageUpload(input: {
  productId: string;
  contentType: AllowedImageType;
  size: number;
}): Promise<PresignedUpload> {
  if (isSupabaseConfigured()) {
    return presignSupabaseImageUpload(input);
  }
  const env = getEnv();
  const key = buildProductImageKey(input.productId, input.contentType);
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: key,
    ContentType: input.contentType,
    ContentLength: input.size,
    CacheControl: "public, max-age=31536000, immutable",
  });
  const uploadUrl = await getSignedUrl(getS3Client(), command, { expiresIn: 300 });
  return {
    uploadUrl,
    key,
    expiresInSeconds: 300,
    headers: {
      "Content-Type": input.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  };
}

export async function getObjectBuffer(
  key: string,
): Promise<{ buffer: Buffer; contentType: string | undefined }> {
  if (isSupabaseConfigured()) {
    return downloadSupabaseObject(key);
  }
  const env = getEnv();
  const response = await getS3Client().send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
  );
  if (!response.Body) throw new Error(`Object ${key} has no body`);
  if (response.ContentLength && response.ContentLength > 20 * 1024 * 1024) {
    throw new Error(`Object ${key} exceeds maximum download size`);
  }
  const bytes = await response.Body.transformToByteArray();
  return { buffer: Buffer.from(bytes), contentType: response.ContentType };
}

export async function putObject(input: {
  key: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
}): Promise<void> {
  if (isSupabaseConfigured()) {
    await uploadSupabaseObject(input);
    return;
  }
  const env = getEnv();
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType,
      CacheControl: input.cacheControl ?? "public, max-age=31536000, immutable",
    }),
  );
}
