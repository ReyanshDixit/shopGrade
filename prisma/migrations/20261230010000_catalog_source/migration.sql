CREATE TYPE "CatalogSource" AS ENUM ('DEMO', 'UNVERIFIED', 'SUPPLIER');

ALTER TABLE "Product"
ADD COLUMN "catalogSource" "CatalogSource" NOT NULL DEFAULT 'UNVERIFIED';

UPDATE "Product"
SET "catalogSource" = 'DEMO',
    "rating" = 0,
    "reviewCount" = 0
WHERE "id" LIKE 'sgprod%';
