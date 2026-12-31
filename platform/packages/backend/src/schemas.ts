import { z } from "zod";

export const workspaceIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, "Workspace id must be 8-64 characters using letters, numbers, hyphen or underscore.");

export const auditIdSchema = z.string().regex(/^[A-Za-z0-9_-]{3,80}$/, "Invalid report id.");

export const shareTokenSchema = z.string().regex(/^shr_[A-Za-z0-9_-]{16,80}$/, "Invalid share token.");

const scoreScale = z.number().min(0).max(100);
const checkStatus = z.enum(["pass", "warn", "fail", "skip"]);
const checkImpact = z.enum(["critical", "high", "medium", "low"]);
const checkCategory = z.enum(["performance", "seo", "content", "accessibility", "shopify", "trust"]);

const evidenceSchema = z
  .object({
    label: z.string().max(80),
    value: z.string().max(400),
    detail: z.string().max(400).optional(),
  })
  .passthrough();

const checkSchema = z
  .object({
    id: z.string().min(2).max(80),
    category: checkCategory,
    title: z.string().min(1).max(160),
    status: checkStatus,
    score: scoreScale.nullable(),
    weight: z.number().min(0).max(50),
    impact: checkImpact,
    summary: z.string().max(1200),
    recommendation: z.string().max(1200).nullable(),
    evidence: z.array(evidenceSchema).max(24),
  })
  .passthrough();

const categorySchema = z
  .object({
    category: checkCategory,
    label: z.string().max(80),
    score: scoreScale.nullable(),
    weight: z.number(),
    status: checkStatus,
    checks: z
      .object({
        total: z.number().int(),
        evaluated: z.number().int(),
        passed: z.number().int(),
        warnings: z.number().int(),
        failed: z.number().int(),
        skipped: z.number().int(),
      })
      .passthrough(),
  })
  .passthrough();

const metricsSchema = z
  .object({
    lcpMs: z.number().nullable(),
    cls: z.number().nullable(),
    tbtMs: z.number().nullable(),
    ttfbMs: z.number().nullable(),
    htmlBytes: z.number(),
    titleLength: z.number(),
    metaDescriptionLength: z.number(),
    h1Count: z.number(),
    imageCount: z.number(),
    imagesMissingAlt: z.number(),
    scriptCount: z.number(),
    blockingScriptCount: z.number(),
    thirdPartyScriptCount: z.number(),
    stylesheetCount: z.number(),
    appCount: z.number(),
    trackerCount: z.number(),
    productSchemaPresent: z.boolean(),
    requestCount: z.number().nullable(),
    transferBytes: z.number().nullable(),
  })
  .passthrough();

export const aiReviewSchema = z
  .object({
    provider: z.enum(["ollama", "openai"]),
    model: z.string().max(120),
    text: z.string().max(12_000),
    durationMs: z.number().min(0),
    generatedAt: z.string().max(40),
    promptVersion: z.string().max(60),
  })
  .passthrough();

export const reportInputSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(100),
    engineVersion: z.string().max(40),
    id: auditIdSchema,
    url: z.string().max(2048).nullable(),
    host: z.string().max(255).nullable(),
    mode: z.enum(["live", "snapshot", "extension", "cli", "web"]),
    auditedAt: z.string().max(40),
    durationMs: z.number().min(0).max(3_600_000),
    score: z
      .object({
        overall: scoreScale,
        grade: z.enum(["A", "B", "C", "D", "F"]),
        confidence: z.number().min(0).max(1),
        categories: z.array(categorySchema).max(8),
      })
      .passthrough(),
    detection: z
      .object({
        detected: z.boolean(),
        confidence: z.number().min(0).max(1),
        strongSignals: z.array(z.string().max(80)).max(20),
        weakSignals: z.array(z.string().max(80)).max(20),
        theme: z
          .object({
            name: z.string().max(120).nullable(),
            id: z.string().max(60).nullable(),
            role: z.string().max(40).nullable(),
          })
          .passthrough(),
        apps: z
          .array(z.object({ id: z.string().max(60), name: z.string().max(80), category: z.string().max(40) }).passthrough())
          .max(60),
        trackers: z.array(z.object({ id: z.string().max(60), name: z.string().max(80) }).passthrough()).max(40),
        consentSignals: z.array(z.string().max(80)).max(20),
        shopifyCdnAssets: z.number(),
        shopifySections: z.number(),
        customerPrivacyApi: z.boolean(),
        trackingPixelCount: z.number(),
      })
      .passthrough(),
    checks: z.array(checkSchema).min(1).max(60),
    metrics: metricsSchema,
    summary: z
      .object({
        passed: z.number().int(),
        warnings: z.number().int(),
        failed: z.number().int(),
        skipped: z.number().int(),
        criticalFindings: z.array(z.string().max(200)).max(10),
      })
      .passthrough(),
    aiReview: aiReviewSchema.optional(),
  })
  .passthrough();

export type ReportInput = z.infer<typeof reportInputSchema>;
