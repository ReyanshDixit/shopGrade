export const CURRENCY = "INR";
export const FREE_SHIPPING_THRESHOLD_MINOR = 99_900;
export const SHIPPING_FLAT_MINOR = 7_900;
export const TAX_RATE_BPS = 1_800;
export const MAX_QTY_PER_ITEM = 10;

export function toMinorUnits(amount: number | string): number {
  const numeric = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(numeric)) {
    throw new Error("Invalid monetary amount");
  }
  return Math.round((numeric + Number.EPSILON) * 100);
}

export function fromMinorUnits(minor: number): number {
  return minor / 100;
}

export function decimalToMinor(value: { toString(): string } | number | string): number {
  return toMinorUnits(value.toString());
}

export function formatMinor(
  minor: number,
  currency: string = CURRENCY,
  locale: string = "en-IN",
): string {
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return formatter.format(minor / 100);
}

export function formatMoney(
  amount: number | string | { toString(): string },
  currency: string = CURRENCY,
  locale: string = "en-IN",
): string {
  return formatMinor(toMinorUnits(amount.toString()), currency, locale);
}

export interface PricingLine {
  unitPriceMinor: number;
  quantity: number;
}

export interface PricingTotals {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export function calculateTotals(
  lines: PricingLine[],
  options?: { discountMinor?: number },
): PricingTotals {
  const subtotalMinor = lines.reduce(
    (sum, line) => sum + line.unitPriceMinor * line.quantity,
    0,
  );
  const discountMinor = Math.min(
    Math.max(0, Math.round(options?.discountMinor ?? 0)),
    subtotalMinor,
  );
  const taxableMinor = subtotalMinor - discountMinor;
  const shippingMinor =
    taxableMinor === 0 || taxableMinor >= FREE_SHIPPING_THRESHOLD_MINOR
      ? 0
      : SHIPPING_FLAT_MINOR;
  const taxMinor = Math.round((taxableMinor * TAX_RATE_BPS) / 10_000);
  return {
    subtotalMinor,
    discountMinor,
    shippingMinor,
    taxMinor,
    totalMinor: taxableMinor + shippingMinor + taxMinor,
  };
}
