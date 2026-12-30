import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertSafeSeedTarget } from "../src/lib/catalog/seed-safety";
import { closeRedis } from "../src/lib/redis";
import { importDemoCatalog } from "./lib/catalog-import";
import { syncSearchIndex } from "./lib/search-sync";

const prisma = new PrismaClient();

async function seedUsers() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "ShopGrade#2026";
  const demoPassword = process.env.SEED_DEMO_PASSWORD || "ShopGrade#2026";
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
      update: { name: user.name, role: user.role, passwordHash: user.passwordHash, isActive: true },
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

  return { adminPassword, demoPassword };
}

async function main(): Promise<void> {
  assertSafeSeedTarget();
  const startedAt = Date.now();
  console.log("Seeding ShopGrade…");

  const credentials = await seedUsers();
  const summary = await importDemoCatalog(prisma, {
    datasetPath: process.env.SEED_DATASET_PATH || undefined,
    refresh: process.env.SEED_REFRESH !== "false",
    cleanupLegacy: process.env.SEED_CLEANUP_LEGACY !== "false",
  });
  const search = await syncSearchIndex(prisma, { reset: true });

  const [productTotal, variantTotal, activeTotal, demoActive] = await Promise.all([
    prisma.product.count(),
    prisma.productVariant.count(),
    prisma.product.count({ where: { status: "ACTIVE" } }),
    prisma.product.count({ where: { status: "ACTIVE", catalogSource: "DEMO" } }),
  ]);

  console.log("");
  console.log(
    `Catalog: ${productTotal.toLocaleString("en-IN")} products (${activeTotal.toLocaleString("en-IN")} active, ${demoActive.toLocaleString("en-IN")} active dataset-backed DEMO listings), ${variantTotal.toLocaleString("en-IN")} variants`,
  );
  console.log(
    `Dataset: ${summary.datasetProducts.toLocaleString("en-IN")} real products across ${summary.categories} categories from a documented public dataset`,
  );
  console.log(
    `Imported this run: ${summary.productsCreated.toLocaleString("en-IN")} products, ${summary.variantsCreated.toLocaleString("en-IN")} variants, ${summary.imagesCreated.toLocaleString("en-IN")} images (${summary.referencedKept} order-referenced products refreshed in place)`,
  );
  if (summary.staleRemoved > 0 || summary.staleArchived > 0) {
    console.log(
      `Stale dataset rows removed from the previous import: ${summary.staleRemoved} deleted, ${summary.staleArchived} archived`,
    );
  }
  if (summary.legacyDeleted > 0 || summary.legacyArchived > 0) {
    console.log(
      `Legacy synthetic catalog cleaned: ${summary.legacyDeleted.toLocaleString("en-IN")} removed, ${summary.legacyArchived} order-referenced rows archived`,
    );
  }
  console.log(
    `Search index: ${search ? `${search.synced.toLocaleString("en-IN")} active products synced` : "skipped"}`,
  );
  console.log(
    "Catalog source: real product names, brands, descriptions and imagery from documented public datasets; prices, discounts, ratings, reviews and stock are simulated in INR for this demo and are not supplier-authoritative.",
  );
  console.log("Local demo accounts:");
  console.log(`  Admin    admin@shopgrade.local    / ${credentials.adminPassword}`);
  console.log(`  Seller   seller@shopgrade.local   / ${credentials.demoPassword}`);
  console.log(`  Customer customer@shopgrade.local / ${credentials.demoPassword}`);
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
