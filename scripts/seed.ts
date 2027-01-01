import "dotenv/config";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertSafeSeedTarget } from "../src/lib/catalog/seed-safety";
import { closeRedis } from "../src/lib/redis";
import { importCatalog } from "./lib/catalog-import";
import { seedShippingRules } from "../src/lib/services/shipping-service";
import { syncSearchIndex } from "./lib/search-sync";

const prisma = new PrismaClient();

async function seedUsers() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || randomBytes(24).toString("hex");
  const demoPassword = process.env.SEED_DEMO_PASSWORD || randomBytes(24).toString("hex");
  const [adminHash, demoHash] = await Promise.all([
    hashPassword(adminPassword),
    hashPassword(demoPassword),
  ]);

  const users = [
    {
      id: "sguseradmin0001",
      email: "admin@shopgrade.local",
      name: "Aarav Mehta",
      role: "ADMIN" as const,
      passwordHash: adminHash,
    },
    {
      id: "sguserseller001",
      email: "seller@shopgrade.local",
      name: "Diya Kapoor",
      role: "SELLER" as const,
      passwordHash: demoHash,
    },
    {
      id: "sgusercustomer1",
      email: "customer@shopgrade.local",
      name: "Rohan Sharma",
      role: "CUSTOMER" as const,
      passwordHash: demoHash,
    },
    {
      id: "sgusercustomer2",
      email: "ananya@shopgrade.local",
      name: "Ananya Iyer",
      role: "CUSTOMER" as const,
      passwordHash: demoHash,
    },
    {
      id: "sgusercustomer3",
      email: "kabir@shopgrade.local",
      name: "Kabir Singh",
      role: "CUSTOMER" as const,
      passwordHash: demoHash,
    },
    {
      id: "sgusercustomer4",
      email: "meera@shopgrade.local",
      name: "Meera Nair",
      role: "CUSTOMER" as const,
      passwordHash: demoHash,
    },
    {
      id: "sgusercustomer5",
      email: "arjun@shopgrade.local",
      name: "Arjun Verma",
      role: "CUSTOMER" as const,
      passwordHash: demoHash,
    },
    {
      id: "sgusercustomer6",
      email: "sara@shopgrade.local",
      name: "Sara Khan",
      role: "CUSTOMER" as const,
      passwordHash: demoHash,
    },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, role: user.role, isActive: true,
        ...((user.role === "ADMIN" ? process.env.SEED_ADMIN_PASSWORD : process.env.SEED_DEMO_PASSWORD) ? { passwordHash: user.passwordHash } : {}) },
      create: { ...user, emailVerifiedAt: new Date("2026-01-15T09:00:00.000Z") },
    });
  }

  await prisma.address.upsert({
    where: { id: "sgaddressdemo01" },
    update: {},
    create: {
      id: "sgaddressdemo01",
      userId: "sgusercustomer1",
      label: "Home",
      fullName: "Rohan Sharma",
      phone: "+91 98765 43210",
      line1: "14, Palm Grove Apartments",
      line2: "Indiranagar 100 Feet Road",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560038",
      country: "IN",
      isDefault: true,
    },
  });


}

async function main(): Promise<void> {
  assertSafeSeedTarget();
  const startedAt = Date.now();
  console.log("Seeding ShopGrade…");

  await seedUsers();
  const summary = await importCatalog(prisma, {
    datasetPath: process.env.SEED_DATASET_PATH || undefined,
    refresh: process.env.SEED_REFRESH !== "false",
    cleanupLegacy: process.env.SEED_CLEANUP_LEGACY !== "false",
  });
  const shippingRules = await seedShippingRules(prisma);
  const search = await syncSearchIndex(prisma, { reset: true });

  const [productTotal, variantTotal, activeTotal] = await Promise.all([
    prisma.product.count(),
    prisma.productVariant.count(),
    prisma.product.count({ where: { status: "ACTIVE" } }),
  ]);

  console.log("");
  console.log(
    `Catalog: ${productTotal.toLocaleString("en-IN")} products (${activeTotal.toLocaleString("en-IN")} active), ${variantTotal.toLocaleString("en-IN")} variants`,
  );
  console.log(
    `Catalog dataset: ${summary.datasetProducts} authentic products across ${summary.categories} categories`,
  );
  console.log(
    `Imported this run: ${summary.productsCreated} products, ${summary.variantsCreated} variants, ${summary.imagesCreated} images (${summary.referencedKept} order-referenced products refreshed in place)`,
  );
  if (summary.staleRemoved > 0 || summary.staleArchived > 0) {
    console.log(
      `Removed superseded catalog rows: ${summary.staleRemoved} deleted, ${summary.staleArchived} order-referenced rows archived`,
    );
  }
  if (summary.legacyCategoriesDeleted > 0) {
    console.log(`Removed ${summary.legacyCategoriesDeleted} empty legacy categories`);
  }
  console.log(`Shipping rules: ${shippingRules} active zones`);
  console.log(
    `Search index: ${search ? `${search.synced.toLocaleString("en-IN")} active products synced` : "skipped"}`,
  );
  console.log("Local demo accounts:");
  console.log("  admin@shopgrade.local, seller@shopgrade.local, customer@shopgrade.local");
  console.log("Set explicit private SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD before seeding to use those accounts. Passwords are not printed.");
  console.log(`Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeRedis().catch(() => undefined);
    await prisma.$disconnect();
  });
