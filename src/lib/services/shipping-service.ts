import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { decimalToMinor } from "@/lib/money";

export type ShippingZone = "metro" | "rest" | "remote";

export interface ShippingRuleRecord {
  zone: ShippingZone;
  name: string;
  minDays: number;
  maxDays: number;
  baseRateMinor: number;
  perItemMinor: number;
  freeShippingThresholdMinor: number | null;
  codAvailable: boolean;
}

/** Deterministic fallback used only if the rules table has not been seeded. */
export const DEFAULT_SHIPPING_RULES: readonly ShippingRuleRecord[] = [
  {
    zone: "metro",
    name: "Metro cities",
    minDays: 1,
    maxDays: 2,
    baseRateMinor: 4900,
    perItemMinor: 1500,
    freeShippingThresholdMinor: 99900,
    codAvailable: true,
  },
  {
    zone: "rest",
    name: "Rest of India",
    minDays: 3,
    maxDays: 5,
    baseRateMinor: 7900,
    perItemMinor: 2000,
    freeShippingThresholdMinor: 99900,
    codAvailable: true,
  },
  {
    zone: "remote",
    name: "Remote and hilly regions",
    minDays: 5,
    maxDays: 8,
    baseRateMinor: 12900,
    perItemMinor: 3000,
    freeShippingThresholdMinor: 199900,
    codAvailable: true,
  },
];

const METRO_PIN_PREFIXES = [
  "110", "111", "121", "122", "201", "400", "401", "410", "411", "412",
  "500", "501", "560", "561", "600", "601", "700", "380", "382",
];
const REMOTE_PIN_PREFIXES = ["18", "19", "73", "74", "75", "76", "77", "78", "79"];
const REMOTE_STATES = [
  "arunachal pradesh", "assam", "manipur", "meghalaya", "mizoram", "nagaland",
  "tripura", "sikkim", "ladakh", "jammu and kashmir", "jammu & kashmir", "andaman and nicobar islands",
];

export interface ShippingDestination {
  city?: string;
  state?: string;
  postalCode?: string;
}

/** Accepts a destination string or structured address and returns the rule zone. */
export function zoneForDestination(destination: string | ShippingDestination): ShippingZone {
  const text =
    typeof destination === "string"
      ? destination
      : [destination.city, destination.state, destination.postalCode].filter(Boolean).join(" ");
  const normalized = text.toLowerCase();
  if (REMOTE_STATES.some((state) => normalized.includes(state))) return "remote";
  const pin = /\b(\d{6})\b/.exec(normalized)?.[1];
  if (pin) {
    if (operator(pin)) return "remote";
    if (METRO_PIN_PREFIXES.some((prefix) => pin.startsWith(prefix))) return "metro";
    return "rest";
  }
  if (REMOTE_PIN_PREFIXES.some((prefix) => normalized.includes(prefix))) return "remote";
  return "rest";
}

function operator(pin: string): boolean {
  return REMOTE_PIN_PREFIXES.some((prefix) => pin.startsWith(prefix));
}

/** Seeds/refreshes the deterministic shipping rule table. */
export async function seedShippingRules(client: PrismaClient | Prisma.TransactionClient = db()): Promise<number> {
  for (const rule of DEFAULT_SHIPPING_RULES) {
    await client.shippingRule.upsert({
      where: { zone: rule.zone },
      update: { ...rule, isActive: true },
      create: { ...rule, isActive: true },
    });
  }
  return DEFAULT_SHIPPING_RULES.length;
}

export async function getShippingRule(zone: ShippingZone): Promise<ShippingRuleRecord> {
  try {
    const rule = await db().shippingRule.findUnique({ where: { zone } });
    if (rule && rule.isActive) {
      return {
        zone: rule.zone as ShippingZone,
        name: rule.name,
        minDays: rule.minDays,
        maxDays: rule.maxDays,
        baseRateMinor: rule.baseRateMinor,
        perItemMinor: rule.perItemMinor,
        freeShippingThresholdMinor: rule.freeShippingThresholdMinor,
        codAvailable: rule.codAvailable,
      };
    }
  } catch {
    // Fall through to deterministic defaults when the table is unavailable.
  }
  return DEFAULT_SHIPPING_RULES.find((rule) => rule.zone === zone) ?? DEFAULT_SHIPPING_RULES[1]!;
}

export interface DemoDeliveryEstimate {
  zone: ShippingZone;
  minDays: number;
  maxDays: number;
  etaFrom: string;
  etaTo: string;
}

export async function estimateDemoDelivery(
  destination: ShippingDestination,
  now = new Date(),
): Promise<DemoDeliveryEstimate | null> {
  const zone = zoneForDestination(destination);
  const rule = await getShippingRule(zone);
  if (
    !Number.isInteger(rule.minDays) ||
    !Number.isInteger(rule.maxDays) ||
    rule.minDays < 0 ||
    rule.maxDays < rule.minDays ||
    rule.maxDays > 365
  ) return null;
  const addDays = (days: number) =>
    new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  return {
    zone,
    minDays: rule.minDays,
    maxDays: rule.maxDays,
    etaFrom: addDays(rule.minDays),
    etaTo: addDays(rule.maxDays),
  };
}

export interface ShippingEstimate {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceMinor: number;
  itemsSubtotalMinor: number;
  zone: ShippingZone;
  zoneName: string;
  shippingMinor: number;
  totalMinor: number;
  minDays: number;
  maxDays: number;
  etaFrom: string;
  etaTo: string;
  freeShipping: boolean;
  freeShippingThresholdMinor: number | null;
  codAvailable: boolean;
  currency: string;
  ruleSource: "rules_table" | "defaults";
}

/** Deterministic shipping + ETA calculation from the ShippingRule row for the zone. */
export async function estimateShippingForProduct(input: {
  productId: string;
  quantity?: number;
  destination: string | ShippingDestination;
  now?: Date;
}): Promise<ShippingEstimate> {
  const quantity = Math.max(1, Math.min(10, Math.floor(input.quantity ?? 1)));
  const product = await db().product.findFirst({
    where: { id: input.productId, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      basePrice: true,
      currency: true,
      variants: {
        where: { isActive: true },
        orderBy: { price: "asc" },
        take: 1,
        select: { price: true, stock: true, reserved: true },
      },
    },
  });
  if (!product) throw notFound("Product not found");
  const variant = product.variants[0];
  const unitPriceMinor = decimalToMinor(variant?.price ?? product.basePrice);
  const itemsSubtotalMinor = unitPriceMinor * quantity;
  const zone = zoneForDestination(input.destination);
  let rule: ShippingRuleRecord = DEFAULT_SHIPPING_RULES.find((item) => item.zone === zone)!;
  let ruleSource: ShippingEstimate["ruleSource"] = "defaults";
  try {
    const row = await db().shippingRule.findUnique({ where: { zone } });
    if (row && row.isActive) {
      rule = {
        zone: row.zone as ShippingZone,
        name: row.name,
        minDays: row.minDays,
        maxDays: row.maxDays,
        baseRateMinor: row.baseRateMinor,
        perItemMinor: row.perItemMinor,
        freeShippingThresholdMinor: row.freeShippingThresholdMinor,
        codAvailable: row.codAvailable,
      };
      ruleSource = "rules_table";
    }
  } catch {
    ruleSource = "defaults";
  }
  const threshold = rule.freeShippingThresholdMinor;
  const freeShipping = threshold !== null && itemsSubtotalMinor >= threshold;
  const shippingMinor = freeShipping
    ? 0
    : rule.baseRateMinor + rule.perItemMinor * (quantity - 1);
  const now = input.now ?? new Date();
  const addDays = (days: number) => {
    const date = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    return date.toISOString().slice(0, 10);
  };
  return {
    productId: product.id,
    productName: product.name,
    quantity,
    unitPriceMinor,
    itemsSubtotalMinor,
    zone,
    zoneName: rule.name,
    shippingMinor,
    totalMinor: itemsSubtotalMinor + shippingMinor,
    minDays: rule.minDays,
    maxDays: rule.maxDays,
    etaFrom: addDays(rule.minDays),
    etaTo: addDays(rule.maxDays),
    freeShipping,
    freeShippingThresholdMinor: threshold,
    codAvailable: rule.codAvailable,
    currency: product.currency,
    ruleSource,
  };
}
