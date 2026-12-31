-- Grade agent: pgvector embeddings, deterministic shipping rules and demo order status.

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'DEMO_PLACED';

CREATE TABLE "ProductEmbedding" (
    "productId" TEXT NOT NULL,
    "model" TEXT NOT NULL DEFAULT 'nomic-embed-text',
    "dimensions" INTEGER NOT NULL DEFAULT 768,
    "contentHash" TEXT NOT NULL,
    "embedding" vector(768),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductEmbedding_pkey" PRIMARY KEY ("productId")
);

CREATE INDEX "ProductEmbedding_model_idx" ON "ProductEmbedding"("model");

ALTER TABLE "ProductEmbedding"
    ADD CONSTRAINT "ProductEmbedding_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ShippingRule" (
    "zone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minDays" INTEGER NOT NULL,
    "maxDays" INTEGER NOT NULL,
    "baseRateMinor" INTEGER NOT NULL,
    "perItemMinor" INTEGER NOT NULL,
    "freeShippingThresholdMinor" INTEGER,
    "codAvailable" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ShippingRule_pkey" PRIMARY KEY ("zone")
);
