import sharp from "sharp";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getObjectBuffer, publicObjectUrl, putObject } from "@/lib/storage/s3";
import { invalidateProductCache } from "@/lib/services/product-service";

export const IMAGE_WIDTHS = [320, 640, 1280] as const;
export const IMAGE_FORMATS = [
  { format: "avif", contentType: "image/avif", quality: 50 },
  { format: "webp", contentType: "image/webp", quality: 78 },
] as const;

export interface ProcessedImage {
  imageId: string;
  url: string;
  cdnKey: string;
  width: number;
  height: number;
  generatedKeys: string[];
}

export async function processProductImage(
  imageId: string,
  sourceKey: string,
): Promise<ProcessedImage> {
  const image = await db().productImage.findUnique({
    where: { id: imageId },
    include: { product: { select: { slug: true } } },
  });
  if (!image) throw new Error(`Product image ${imageId} not found`);
  if (image.status === "READY" && image.cdnKey) {
    return {
      imageId,
      url: image.url,
      cdnKey: image.cdnKey,
      width: image.width,
      height: image.height,
      generatedKeys: [],
    };
  }

  await db().productImage.update({
    where: { id: imageId },
    data: { status: "PROCESSING" },
  });

  try {
    const { buffer } = await getObjectBuffer(sourceKey);
    const original = sharp(buffer, { failOn: "error", limitInputPixels: 40_000_000 });
    const metadata = await original.metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error("Uploaded file is not a readable image");
    }

    const baseKey = sourceKey.replace(/\.[^./]+$/, "");
    const generatedKeys: string[] = [];
    let primaryKey = "";
    let primaryWidth = 0;
    let primaryHeight = 0;

    for (const { format, contentType, quality } of IMAGE_FORMATS) {
      for (const width of IMAGE_WIDTHS) {
        const { data, info } = await sharp(buffer, {
          failOn: "error",
          limitInputPixels: 40_000_000,
        })
          .rotate()
          .resize({ width, withoutEnlargement: true, fit: "inside" })
          .toFormat(format, { quality })
          .toBuffer({ resolveWithObject: true });
        const derivativeKey = `${baseKey}/w${width}.${format}`;
        await putObject({ key: derivativeKey, body: data, contentType });
        generatedKeys.push(derivativeKey);
        if (format === "webp" && width === 1280) {
          primaryKey = derivativeKey;
          primaryWidth = info.width;
          primaryHeight = info.height;
        }
      }
    }

    if (!primaryKey) {
      primaryKey = generatedKeys[generatedKeys.length - 1] ?? sourceKey;
      primaryWidth = metadata.width;
      primaryHeight = metadata.height;
    }

    const url = publicObjectUrl(primaryKey);
    await db().productImage.update({
      where: { id: imageId },
      data: {
        url,
        cdnKey: primaryKey,
        width: primaryWidth,
        height: primaryHeight,
        status: "READY",
      },
    });
    await invalidateProductCache([image.product.slug]);
    logger.info({ imageId, primaryKey, derivatives: generatedKeys.length }, "product image processed");
    return {
      imageId,
      url,
      cdnKey: primaryKey,
      width: primaryWidth,
      height: primaryHeight,
      generatedKeys,
    };
  } catch (error) {
    await db().productImage.update({
      where: { id: imageId },
      data: { status: "FAILED" },
    });
    throw error;
  }
}
