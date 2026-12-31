import { randomUUID } from "node:crypto";
import { ApiError } from "@/lib/errors";

export const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;

export type AllowedImageType = keyof typeof ALLOWED_IMAGE_TYPES;

export interface PresignedUpload {
  uploadUrl: string;
  key: string;
  expiresInSeconds: number;
  headers: Record<string, string>;
}

export function buildProductImageKey(productId: string, contentType: string): string {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) {
    throw new ApiError(400, "BAD_REQUEST", "Invalid product id");
  }
  const extension = ALLOWED_IMAGE_TYPES[contentType as AllowedImageType];
  if (!extension) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported image type");
  }
  return `products/${productId}/${randomUUID()}.${extension}`;
}
