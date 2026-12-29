import "dotenv/config";
import { PrismaClient, type Prisma, type ProductStatus } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { isMeiliConfigured } from "../src/lib/env";

const prisma = new PrismaClient();

interface CategorySeed {
  name: string;
  slug: string;
  description: string;
  items: string[];
  variants: string[];
  minPrice: number;
  maxPrice: number;
  warranty: string;
}

const CATEGORIES: CategorySeed[] = [
  {
    name: "Electronics",
    slug: "electronics",
    description: "Audio, smart home and everyday gadgets that just work.",
    items: [
      "Wireless Noise-Cancelling Headphones",
      "True Wireless Earbuds",
      "Bluetooth Party Speaker",
      "Smart Watch",
      "Portable Power Bank",
      "4K Streaming Stick",
      "Mirrorless Camera Kit",
      "LED Desk Lamp with Charger",
    ],
    variants: ["Midnight Black", "Cloud White", "Graphite", "Ocean Blue"],
    minPrice: 1499,
    maxPrice: 24999,
    warranty: "1 year manufacturer warranty",
  },
  {
    name: "Mobiles & Accessories",
    slug: "mobiles-accessories",
    description: "Cases, chargers, cables and accessories built for daily use.",
    items: [
      "MagSafe Phone Case",
      "65W GaN Fast Charger",
      "Braided USB-C Cable",
      "Tempered Glass Screen Guard",
      "Car Phone Mount",
      "Phone Ring Holder",
      "Wireless Charging Pad",
      "Tablet Flip Cover",
    ],
    variants: ["Standard", "Pro", "Ultra"],
    minPrice: 299,
    maxPrice: 4999,
    warranty: "6 month replacement warranty",
  },
  {
    name: "Computers & Laptops",
    slug: "computers-laptops",
    description: "Reliable computing gear for work, study and play.",
    items: [
      "Mechanical Keyboard",
      "Wireless Ergonomic Mouse",
      "27-inch QHD Monitor",
      "USB-C Docking Station",
      "Laptop Sleeve",
      "Noise-Cancelling Headset",
      "Aluminium Laptop Stand",
      "Portable SSD",
    ],
    variants: ["Space Grey", "Silver", "Midnight"],
    minPrice: 799,
    maxPrice: 34999,
    warranty: "1 year manufacturer warranty",
  },
  {
    name: "Home & Kitchen",
    slug: "home-kitchen",
    description: "Cookware, storage and small appliances for a calmer home.",
    items: [
      "Cast Iron Skillet",
      "Airtight Storage Jar Set",
      "Electric Kettle",
      "Ceramic Dinner Set",
      "Pour-Over Coffee Maker",
      "Insulated Lunch Box",
      "Non-Stick Tawa",
      "Bamboo Chopping Board",
    ],
    variants: ["1 L", "1.5 L", "2 L", "Family"],
    minPrice: 349,
    maxPrice: 8999,
    warranty: "1 year appliance warranty",
  },
  {
    name: "Furniture",
    slug: "furniture",
    description: "Solid, easy-to-assemble pieces for every room.",
    items: [
      "Oak Study Desk",
      "Ergonomic Mesh Chair",
      "3-Seater Fabric Sofa",
      "Bedside Table",
      "Bookshelf with Doors",
      "Shoe Rack",
      "Coffee Table",
      "Floor Lamp",
    ],
    variants: ["Natural Oak", "Walnut", "Charcoal"],
    minPrice: 2499,
    maxPrice: 42999,
    warranty: "2 year frame warranty",
  },
  {
    name: "Fashion",
    slug: "fashion",
    description: "Wardrobe staples in breathable, durable fabrics.",
    items: [
      "Oversized Cotton T-Shirt",
      "Linen Casual Shirt",
      "Relaxed Fit Jeans",
      "Merino Wool Sweater",
      "Everyday Tote Bag",
      "Canvas Sneakers",
      "Pleated Midi Skirt",
      "Denim Jacket",
    ],
    variants: ["Small", "Medium", "Large", "X-Large"],
    minPrice: 599,
    maxPrice: 4999,
    warranty: "30 day size exchange",
  },
  {
    name: "Footwear",
    slug: "footwear",
    description: "Cushioned, supportive footwear for work and weekends.",
    items: [
      "Running Shoes",
      "Leather Derby Shoes",
      "Everyday Slides",
      "Cushioned Walking Sneakers",
      "Chelsea Boots",
      "Sports Sandals",
      "Ballet Flats",
      "Trail Hiking Shoes",
    ],
    variants: ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10"],
    minPrice: 899,
    maxPrice: 7999,
    warranty: "90 day sole warranty",
  },
  {
    name: "Beauty & Personal Care",
    slug: "beauty-personal-care",
    description: "Dermat-tested skincare, haircare and grooming essentials.",
    items: [
      "Vitamin C Face Serum",
      "Ceramide Moisturiser",
      "Gentle Foaming Cleanser",
      "Argan Hair Oil",
      "Mineral Sunscreen SPF 50",
      "Beard Trimmer",
      "Body Lotion",
      "Lip Balm Trio",
    ],
    variants: ["30 ml", "50 ml", "100 ml"],
    minPrice: 199,
    maxPrice: 2499,
    warranty: "Dermatologist tested",
  },
  {
    name: "Sports & Fitness",
    slug: "sports-fitness",
    description: "Gear that helps you move, lift and recover.",
    items: [
      "Anti-Slip Yoga Mat",
      "Adjustable Dumbbell Set",
      "Resistance Band Kit",
      "Insulated Sports Bottle",
      "Cricket Bat",
      "Badminton Racket",
      "Skipping Rope",
      "Foam Roller",
    ],
    variants: ["Standard", "Pro", "Competition"],
    minPrice: 299,
    maxPrice: 9999,
    warranty: "6 month warranty",
  },
  {
    name: "Toys & Games",
    slug: "toys-games",
    description: "Creative, safe and screen-free fun for all ages.",
    items: [
      "Wooden Building Blocks",
      "Strategy Board Game",
      "Remote Control Car",
      "STEM Robotics Kit",
      "Jigsaw Puzzle 1000 Pieces",
      "Plush Bear",
      "Magnetic Tiles Set",
      "Art Colouring Kit",
    ],
    variants: ["Starter", "Classic", "Deluxe"],
    minPrice: 299,
    maxPrice: 4999,
    warranty: "Non-toxic materials certified",
  },
  {
    name: "Baby Care",
    slug: "baby-care",
    description: "Soft, gentle and practical essentials for little ones.",
    items: [
      "Organic Cotton Onesies",
      "Baby Feeding Bottle",
      "Diaper Changing Mat",
      "Baby Bath Tub",
      "Muslin Swaddle Wraps",
      "Silicon Teether Set",
      "Baby Monitor",
      "Stroller Organiser",
    ],
    variants: ["0-3 months", "3-6 months", "6-12 months"],
    minPrice: 249,
    maxPrice: 7999,
    warranty: "BPA-free and baby-safe",
  },
  {
    name: "Books & Stationery",
    slug: "books-stationery",
    description: "Notebooks, pens and reads worth keeping.",
    items: [
      "Dotted Hardbound Notebook",
      "Gel Pen Set",
      "Weekly Desk Planner",
      "Fountain Pen",
      "Watercolour Sketchbook",
      "Bestselling Fiction Paperback",
      "Business Strategy Hardback",
      "Sticky Notes Bundle",
    ],
    variants: ["A5", "A4", "B6"],
    minPrice: 99,
    maxPrice: 1499,
    warranty: "Acid-free paper",
  },
  {
    name: "Grocery",
    slug: "grocery",
    description: "Pantry staples and everyday essentials, freshly sourced.",
    items: [
      "Cold-Pressed Groundnut Oil",
      "Single-Origin Coffee Beans",
      "Assam CTC Tea",
      "Basmati Rice",
      "Roasted Almonds",
      "Organic Honey",
      "Whole Wheat Atta",
      "Dark Chocolate Bar",
    ],
    variants: ["250 g", "500 g", "1 kg"],
    minPrice: 99,
    maxPrice: 1299,
    warranty: "FSSAI certified",
  },
  {
    name: "Health & Wellness",
    slug: "health-wellness",
    description: "Supplements and devices to support everyday wellbeing.",
    items: [
      "Whey Protein Powder",
      "Multivitamin Tablets",
      "Digital BP Monitor",
      "Pulse Oximeter",
      "Electric Heating Pad",
      "Omega-3 Capsules",
      "Herbal Green Tea",
      "Posture Corrector",
    ],
    variants: ["30 servings", "60 servings", "90 servings"],
    minPrice: 299,
    maxPrice: 4999,
    warranty: "Lab tested",
  },
  {
    name: "Automotive",
    slug: "automotive",
    description: "Car and bike care for Indian roads.",
    items: [
      "Microfibre Car Cleaning Cloth",
      "Portable Tyre Inflator",
      "Car Vacuum Cleaner",
      "Magnetic Phone Holder",
      "Emergency Roadside Kit",
      "Car Perfume Diffuser",
      "Helmet Cleaning Kit",
      "Windshield Sunshade",
    ],
    variants: ["Standard", "Premium"],
    minPrice: 199,
    maxPrice: 4999,
    warranty: "1 year warranty",
  },
  {
    name: "Pet Supplies",
    slug: "pet-supplies",
    description: "Food, toys and comfort for cats and dogs.",
    items: [
      "Orthopedic Dog Bed",
      "Grain-Free Dog Food",
      "Cat Scratching Post",
      "Slow Feeder Bowl",
      "Retractable Leash",
      "Cat Litter Tray",
      "Interactive Treat Toy",
      "Pet Grooming Brush",
    ],
    variants: ["Small", "Medium", "Large"],
    minPrice: 199,
    maxPrice: 6999,
    warranty: "Vet approved",
  },
];

const BRANDS = [
  "Aurelia",
  "Northwind",
  "Klyra",
  "Vestara",
  "Optiva",
  "Lumen & Co",
  "Terrabloom",
  "Zephyr",
  "Craftora",
  "Nimbus",
  "Vireo",
  "Halcyon",
  "Mosswood",
  "Quanta",
  "Solace",
  "Brevio",
  "Fable",
  "Kestrel",
  "Orivo",
  "Palladium",
  "Verve",
  "Wovenly",
  "Yuvara",
  "Zenova",
];

const SERIES = [
  "Series 3",
  "Series 5",
  "Series 7",
  "Pro",
  "Pro Max",
  "Lite",
  "Plus",
  "Air",
  "Neo",
  "Prime",
  "Classic",
  "Studio",
  "Everyday",
  "Edge",
  "Essential",
  "Signature",
];

const TAG_POOL = ["premium", "eco", "trending", "handpicked", "limited", "new"] as const;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261229);
const randInt = (min: number, max: number): number =>
  Math.floor(rand() * (max - min + 1)) + min;
const pick = <T,>(values: readonly T[]): T =>
  values[Math.floor(rand() * values.length)] as T;

function slugPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function roundRupee(value: number): number {
  return Math.max(1, Math.round(value));
}

function chunk<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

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

async function seedCategories(): Promise<Map<string, { id: string; seed: CategorySeed }>> {
  const map = new Map<string, { id: string; seed: CategorySeed }>();
  for (const [index, seed] of CATEGORIES.entries()) {
    const id = `sgcat${String(index + 1).padStart(2, "0")}`;
    const category = await prisma.category.upsert({
      where: { slug: seed.slug },
      update: { name: seed.name, description: seed.description },
      create: { id, name: seed.name, slug: seed.slug, description: seed.description },
    });
    map.set(seed.slug, { id: category.id, seed });
  }
  return map;
}

interface SeedSummary {
  products: number;
  variants: number;
  images: number;
}

async function seedCatalog(
  count: number,
  categories: Map<string, { id: string; seed: CategorySeed }>,
): Promise<SeedSummary> {
  const existing = await prisma.product.count();
  if (existing > 0 && process.env.SEED_FORCE !== "true") {
    console.log(`Catalog already has ${existing} products; skipping product generation (set SEED_FORCE=true to add more).`);
    return { products: 0, variants: 0, images: 0 };
  }

  const seedStart = new Date("2026-12-20T12:00:00.000Z").getTime();
  let variantCounter = 0;
  let imageCounter = 0;
  const summary: SeedSummary = { products: 0, variants: 0, images: 0 };

  const categoryList = CATEGORIES.map((seed) => {
    const entry = categories.get(seed.slug);
    if (!entry) throw new Error(`Category ${seed.slug} was not created`);
    return { id: entry.id, seed };
  });

  for (let batchStart = 0; batchStart < count; batchStart += 400) {
    const batchEnd = Math.min(count, batchStart + 400);
    const products: Prisma.ProductCreateManyInput[] = [];
    const variants: Prisma.ProductVariantCreateManyInput[] = [];
    const images: Prisma.ProductImageCreateManyInput[] = [];

    for (let index = batchStart; index < batchEnd; index += 1) {
      const category = categoryList[index % categoryList.length]!;
      const categorySeed = category.seed;
      const brand = pick(BRANDS);
      const item = categorySeed.items[(Math.floor(index / categoryList.length) + randInt(0, categorySeed.items.length - 1)) % categorySeed.items.length]!;
      const series = pick(SERIES);
      const productId = `sgprod${String(index + 1).padStart(8, "0")}`;
      const name = `${brand} ${item} ${series}`.replace(/\s+/g, " ").trim();
      const slug = `${slugPart(brand)}-${slugPart(item)}-${slugPart(series)}-${index + 1}`.slice(0, 120);

      const roll = rand();
      const status: ProductStatus = roll < 0.955 ? "ACTIVE" : roll < 0.985 ? "DRAFT" : "ARCHIVED";

      const span = categorySeed.maxPrice - categorySeed.minPrice;
      const rawPrice = categorySeed.minPrice + Math.round((rand() * span) / 10) * 10;
      const priceRupees = roundRupee(rawPrice) + (rand() < 0.45 ? 0.99 : 0);
      const basePrice = Number(priceRupees.toFixed(2));

      const tags = new Set<string>();
      if ((index + 1) % 10 === 0) tags.add("new");
      if ((index + 1) % 13 === 0) tags.add("bestseller");
      if ((index + 1) % 7 === 0) tags.add("deal");
      if (rand() < 0.22) tags.add(pick(TAG_POOL));
      if (rand() < 0.12) tags.add(pick(TAG_POOL));
      const tagList = [...tags].slice(0, 5);

      const createdAt = new Date(seedStart - randInt(0, 180) * 86_400_000);
      const rating = (3.4 + rand() * 1.6).toFixed(2);
      const reviewCount = randInt(0, 2400);

      const variantCount = 1 + (rand() < 0.45 ? 1 : 0) + (rand() < 0.2 ? 1 : 0);
      const optionPool = [...categorySeed.variants];
      const chosenOptions: string[] = [];
      for (let v = 0; v < variantCount && optionPool.length > 0; v += 1) {
        const [option] = optionPool.splice(randInt(0, optionPool.length - 1), 1);
        if (option) chosenOptions.push(option);
      }
      if (chosenOptions.length === 0) chosenOptions.push("Default");

      const compareRoll = rand();
      const compareAtForDefault =
        compareRoll < 0.3
          ? Number((Math.round(basePrice * (1.15 + rand() * 0.3)) + 0.99).toFixed(2))
          : null;

      let defaultSku = "";
      for (let v = 0; v < chosenOptions.length; v += 1) {
        variantCounter += 1;
        const variantId = `sgvar${String(variantCounter).padStart(8, "0")}`;
        const optionName = chosenOptions[v]!;
        const variantName = chosenOptions.length === 1 ? "Default" : optionName;
        const variantPrice =
          v === 0
            ? basePrice
            : Number((Math.round(basePrice + (100 + randInt(0, 8) * 50) * v)).toFixed(2));
        const compareAtPrice =
          v === 0
            ? compareAtForDefault
            : rand() < 0.3
              ? Number((Math.round(variantPrice * (1.15 + rand() * 0.3)) + 0.99).toFixed(2))
              : null;
        const sku = `SG${String((index % 16) + 1).padStart(2, "0")}${String(index + 1).padStart(6, "0")}V${v + 1}`;
        if (v === 0) defaultSku = sku;
        const stockRoll = rand();
        const stock = stockRoll < 0.04 ? 0 : stockRoll < 0.12 ? randInt(1, 8) : randInt(12, 240);
        variants.push({
          id: variantId,
          productId,
          sku,
          name: variantName,
          attributes: chosenOptions.length > 1 ? { Option: optionName } : {},
          price: variantPrice.toFixed(2),
          compareAtPrice: compareAtPrice !== null ? compareAtPrice.toFixed(2) : null,
          stock,
          reserved: 0,
          weightGrams: randInt(120, 3200),
          isActive: true,
          createdAt,
          updatedAt: createdAt,
        });
      }

      const imageCount = rand() < 0.35 ? 2 : 1;
      for (let n = 0; n < imageCount; n += 1) {
        imageCounter += 1;
        images.push({
          id: `sgimg${String(imageCounter).padStart(8, "0")}`,
          productId,
          url: `https://picsum.photos/seed/${slug}-${n + 1}/800/800`,
          alt: `${name} — view ${n + 1}`,
          status: "READY",
          width: 800,
          height: 800,
          position: n,
          createdAt,
          updatedAt: createdAt,
        });
      }

      products.push({
        id: productId,
        name,
        slug,
        description: [
          `${name} from ${brand}, part of our ${categorySeed.name} edit.`,
          `${categorySeed.description}`,
          `Every unit is quality checked before dispatch. ${categorySeed.warranty}.`,
          `This listing ships with GST invoice and is eligible for 7-day returns when unused and in original packaging.`,
        ].join("\n\n"),
        brand,
        status,
        categoryId: category.id,
        sellerId: index % 3 === 0 ? "sguserseller001" : null,
        basePrice: basePrice.toFixed(2),
        currency: "INR",
        rating,
        reviewCount,
        tags: tagList,
        specs: {
          Brand: brand,
          SKU: defaultSku,
          Category: categorySeed.name,
          Warranty: categorySeed.warranty,
        },
        createdAt,
        updatedAt: createdAt,
      });
    }

    await prisma.$transaction([
      prisma.product.createMany({ data: products, skipDuplicates: true }),
      prisma.productVariant.createMany({ data: variants, skipDuplicates: true }),
      prisma.productImage.createMany({ data: images, skipDuplicates: true }),
    ]);

    summary.products += products.length;
    summary.variants += variants.length;
    summary.images += images.length;
    process.stdout.write(
      `\rSeeded ${summary.products}/${count} products (${summary.variants} variants, ${summary.images} images)`,
    );
  }
  process.stdout.write("\n");
  return summary;
}

async function syncSearchIndex(): Promise<void> {
  if (!isMeiliConfigured()) {
    console.log("MEILISEARCH_URL not set; skipping search index sync (PostgreSQL full-text fallback is active).");
    return;
  }
  try {
    const { ensureProductsIndex, syncProductsToSearch } = await import("../src/lib/search/meili");
    await ensureProductsIndex();
    const rows = await prisma.product.findMany({
      where: { status: "ACTIVE" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    let synced = 0;
    for (const ids of chunk(rows.map((row) => row.id), 500)) {
      synced += await syncProductsToSearch(ids);
    }
    console.log(`Meilisearch index synced with ${synced} active products.`);
  } catch (error) {
    console.warn(
      "Meilisearch sync failed; storefront will use PostgreSQL fallback until the next sync:",
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function main(): Promise<void> {
  const productCount = Math.max(100, Number(process.env.SEED_PRODUCTS || 12000));
  const startedAt = Date.now();
  console.log("Seeding shopGrade…");

  const credentials = await seedUsers();
  const categories = await seedCategories();
  const summary = await seedCatalog(productCount, categories);
  await syncSearchIndex();

  const [productTotal, variantTotal, activeTotal] = await Promise.all([
    prisma.product.count(),
    prisma.productVariant.count(),
    prisma.product.count({ where: { status: "ACTIVE" } }),
  ]);

  console.log("");
  console.log(`Catalog: ${productTotal.toLocaleString("en-IN")} products (${activeTotal.toLocaleString("en-IN")} active), ${variantTotal.toLocaleString("en-IN")} variants`);
  console.log(`Created in this run: ${summary.products.toLocaleString("en-IN")} products, ${summary.variants.toLocaleString("en-IN")} variants, ${summary.images.toLocaleString("en-IN")} images`);
  console.log("Demo accounts:");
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
    await prisma.$disconnect();
  });
