import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address")
  .max(254);

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(128, "Password is too long");

export function passwordIssues(password: string): string[] {
  const issues: string[] = [];
  if (password.length < 10) issues.push("at least 10 characters");
  if (!/[a-z]/.test(password)) issues.push("one lowercase letter");
  if (!/[A-Z]/.test(password)) issues.push("one uppercase letter");
  if (!/[0-9]/.test(password)) issues.push("one number");
  return issues;
}

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(100),
  email: emailSchema,
  password: passwordSchema,
  next: z.string().max(200).optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
  next: z.string().max(200).optional(),
});

export const addressSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9][0-9\s-]{7,18}$/, "Enter a valid phone number"),
  line1: z.string().trim().min(4).max(200),
  line2: z.string().trim().max(200).optional().or(z.literal("")),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  postalCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 -]{2,11}$/, "Enter a valid postal code"),
  country: z.string().trim().length(2).default("IN"),
});

export const paymentMethodValues = ["card", "upi", "cod", "demo"] as const;

export const paymentMethodSchema = z.enum(paymentMethodValues);

export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const checkoutSchema = z.object({
  shippingAddress: addressSchema,
  billingAddress: addressSchema.optional(),
  email: emailSchema.optional(),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
  paymentMethod: paymentMethodSchema.default("card"),
});

export const cartItemAddSchema = z.object({
  variantId: z.string().min(1).max(64),
  quantity: z.coerce.number().int().min(1).max(10).default(1),
});

export const cartItemUpdateSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(10),
});

export const productSortValues = [
  "relevance",
  "newest",
  "price_asc",
  "price_desc",
  "rating",
] as const;

export type ProductSort = (typeof productSortValues)[number];

const optionalNumber = (max: number) =>
  z.preprocess(
    (value) => (value === "" || value === undefined || value === null ? undefined : value),
    z.coerce.number().min(0).max(max).optional(),
  );

export const productSearchSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  category: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,80}$/)
    .optional(),
  brand: z.string().trim().max(80).optional(),
  tag: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional(),
  minPrice: optionalNumber(10_000_000),
  maxPrice: optionalNumber(10_000_000),
  sort: z.enum(productSortValues).default("relevance"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});

export type ProductSearchInput = z.infer<typeof productSearchSchema>;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens")
  .min(2)
  .max(80);

export const adminProductCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  slug: slugSchema.optional(),
  description: z.string().trim().min(10).max(10_000),
  brand: z.string().trim().min(1).max(80),
  categoryId: z.string().min(1).max(64),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).default("DRAFT"),
  catalogSource: z.enum(["DEMO", "UNVERIFIED", "SUPPLIER"]).default("UNVERIFIED"),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  price: z.coerce.number().min(0.01).max(10_000_000),
  compareAtPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  stock: z.coerce.number().int().min(0).max(10_000_000),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/, "SKU must be 3-40 uppercase alphanumeric characters"),
  weightGrams: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const adminProductUpdateSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  slug: slugSchema.optional(),
  description: z.string().trim().min(10).max(10_000).optional(),
  brand: z.string().trim().min(1).max(80).optional(),
  categoryId: z.string().min(1).max(64).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  catalogSource: z.enum(["DEMO", "UNVERIFIED", "SUPPLIER"]).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  price: z.coerce.number().min(0.01).max(10_000_000).optional(),
  compareAtPrice: z.coerce.number().min(0).max(10_000_000).nullable().optional(),
  stock: z.coerce.number().int().min(0).max(10_000_000).optional(),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/)
    .optional(),
  weightGrams: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

export const adminProductListSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const orderStatusUpdateSchema = z.object({
  status: z.enum(["PROCESSING", "SHIPPED", "DELIVERED"]),
});

export const presignImageSchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
  size: z.coerce.number().int().min(1).max(8 * 1024 * 1024),
});

export const finalizeImageSchema = z.object({
  key: z
    .string()
    .min(10)
    .max(300)
    .regex(/^products\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/, "Invalid object key"),
  alt: z.string().trim().max(160).optional(),
  position: z.coerce.number().int().min(0).max(100).optional(),
});

export type AddressInput = z.infer<typeof addressSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type AdminProductCreateInput = z.infer<typeof adminProductCreateSchema>;
export type AdminProductUpdateInput = z.infer<typeof adminProductUpdateSchema>;
