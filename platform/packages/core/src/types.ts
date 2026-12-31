export const ENGINE_VERSION = "1.1.0";
export const REPORT_SCHEMA_VERSION = 1;

export type AuditMode = "live" | "snapshot" | "extension" | "cli" | "web";

export type CheckCategory = "performance" | "seo" | "content" | "accessibility" | "shopify" | "trust";
export type CheckStatus = "pass" | "warn" | "fail" | "skip";
export type CheckImpact = "critical" | "high" | "medium" | "low";

export type AppCategory =
  | "marketing"
  | "support"
  | "reviews"
  | "analytics"
  | "payments"
  | "logistics"
  | "other";

export interface EvidenceItem {
  label: string;
  value: string;
  detail?: string;
}

export interface AuditCheckResult {
  id: string;
  category: CheckCategory;
  title: string;
  status: CheckStatus;
  /** 0-100, or null when the check was skipped (not applicable / missing data). */
  score: number | null;
  weight: number;
  impact: CheckImpact;
  summary: string;
  recommendation: string | null;
  evidence: EvidenceItem[];
}

export interface CategoryScore {
  category: CheckCategory;
  label: string;
  score: number | null;
  weight: number;
  status: "pass" | "warn" | "fail" | "skip";
  checks: {
    total: number;
    evaluated: number;
    passed: number;
    warnings: number;
    failed: number;
    skipped: number;
  };
}

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface ScoreSummary {
  overall: number;
  grade: Grade;
  /** Fraction (0-1) of check weight that produced a real score (evaluated vs skipped checks). */
  confidence: number;
  categories: CategoryScore[];
}

export interface DetectedApp {
  id: string;
  name: string;
  category: AppCategory;
}

export interface DetectedTracker {
  id: string;
  name: string;
}

export interface ShopifyTheme {
  name: string | null;
  id: string | null;
  role: string | null;
}

export interface ShopifyDetection {
  detected: boolean;
  confidence: number;
  strongSignals: string[];
  weakSignals: string[];
  theme: ShopifyTheme;
  apps: DetectedApp[];
  trackers: DetectedTracker[];
  consentSignals: string[];
  shopifyCdnAssets: number;
  shopifySections: number;
  customerPrivacyApi: boolean;
  trackingPixelCount: number;
}

export interface ProductSchemaInfo {
  present: boolean;
  valid: boolean;
  hasName: boolean;
  hasPrice: boolean;
  hasAvailability: boolean;
  hasBrand: boolean;
}

export interface JsonLdSummary {
  types: string[];
  validBlocks: number;
  invalidBlocks: number;
  product: ProductSchemaInfo | null;
}

export interface ImageInfo {
  src: string;
  alt: string | null;
  width: number | null;
  height: number | null;
  loading: string | null;
  srcset: string | null;
  isPixel: boolean;
}

export interface LinkInfo {
  href: string;
  text: string;
  rel: string | null;
  target: string | null;
  internal: boolean;
}

export interface HeadingInfo {
  level: number;
  text: string;
}

export interface FormControlInfo {
  tag: string;
  type: string | null;
  id: string | null;
  name: string | null;
  hasLabel: boolean;
}

export interface UnnamedControlInfo {
  tag: string;
  description: string;
}

export interface AccessibilityInfo {
  headings: HeadingInfo[];
  formControls: FormControlInfo[];
  hasMainLandmark: boolean;
  hasSkipLink: boolean;
  positiveTabindexCount: number;
  ariaHiddenFocusableCount: number;
  unnamedControls: UnnamedControlInfo[];
  viewportBlocksZoom: boolean;
}

export interface PlaceholderLinkInfo {
  href: string;
  text: string;
}

export interface ContentInfo {
  placeholderLinks: PlaceholderLinkInfo[];
  genericLinks: PlaceholderLinkInfo[];
}

export interface ScriptInfo {
  src: string | null;
  isThirdParty: boolean;
  isShopify: boolean;
  inHead: boolean;
  isBlocking: boolean;
  async: boolean;
  defer: boolean;
  type: string | null;
  bytes: number;
}

export interface StylesheetInfo {
  href: string;
  inHead: boolean;
  isBlocking: boolean;
  isThirdParty: boolean;
}

export interface StoreSnapshot {
  url: string | null;
  host: string | null;
  protocol: string | null;
  fetchedAt: string;
  htmlBytes: number;
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  canonical: string | null;
  lang: string | null;
  viewport: string | null;
  h1s: string[];
  images: ImageInfo[];
  links: LinkInfo[];
  scripts: ScriptInfo[];
  inlineScriptBytes: number;
  inlineScriptText: string;
  stylesheets: StylesheetInfo[];
  inlineStyleBlocks: number;
  preconnects: string[];
  jsonLd: JsonLdSummary;
  og: {
    title: string | null;
    description: string | null;
    image: string | null;
    type: string | null;
    imageWidth: number | null;
    imageHeight: number | null;
    imageAlt: string | null;
  };
  twitterCard: string | null;
  hasFavicon: boolean;
  accessibility: AccessibilityInfo;
  content: ContentInfo;
  shopify: ShopifyDetection;
  httpHeaders: Record<string, string>;
}

export interface RuntimeProbe {
  lcpMs?: number;
  cls?: number;
  tbtMs?: number;
  longTaskMs?: number;
  longTaskCount?: number;
  inpMs?: number;
  navigation?: {
    ttfbMs?: number;
    domContentLoadedMs?: number;
    loadMs?: number;
  };
  resources?: {
    count: number;
    transferSizeBytes: number;
    thirdPartyCount?: number;
  };
  lcpElement?: {
    tagName?: string;
    src?: string;
  };
  viewport?: {
    width: number;
    height: number;
  };
}

export interface AuditInput {
  url: string | null;
  html: string;
  probe?: RuntimeProbe | null;
  mode?: AuditMode;
  httpHeaders?: Record<string, string>;
}

export interface AuditMetrics {
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  ttfbMs: number | null;
  htmlBytes: number;
  titleLength: number;
  metaDescriptionLength: number;
  h1Count: number;
  imageCount: number;
  imagesMissingAlt: number;
  scriptCount: number;
  blockingScriptCount: number;
  thirdPartyScriptCount: number;
  stylesheetCount: number;
  appCount: number;
  trackerCount: number;
  productSchemaPresent: boolean;
  requestCount: number | null;
  transferBytes: number | null;
}

export interface AuditReport {
  schemaVersion: number;
  engineVersion: string;
  id: string;
  url: string | null;
  host: string | null;
  mode: AuditMode;
  auditedAt: string;
  durationMs: number;
  score: ScoreSummary;
  detection: ShopifyDetection;
  checks: AuditCheckResult[];
  metrics: AuditMetrics;
  summary: {
    passed: number;
    warnings: number;
    failed: number;
    skipped: number;
    criticalFindings: string[];
  };
  aiReview?: AiReviewResult;
}

export type AiProvider = "ollama" | "openai";

export interface AiReviewConfig {
  provider: AiProvider;
  endpoint: string;
  model: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface AiReviewResult {
  provider: AiProvider;
  model: string;
  text: string;
  durationMs: number;
  generatedAt: string;
  promptVersion: string;
}

export interface WorkspacePlan {
  id: "free" | "pro" | "agency";
  name: string;
  priceMonthlyUsd: number;
  auditLimitPerMonth: number;
  seats: number;
  features: string[];
}
