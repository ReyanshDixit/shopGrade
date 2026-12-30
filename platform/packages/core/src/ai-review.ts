import type {
  AiProvider,
  AiReviewConfig,
  AiReviewResult,
  AuditCheckResult,
  AuditReport,
  EvidenceItem,
} from "./types";
import { redactUrl, truncate } from "./utils";

export const AI_REVIEW_PROMPT_VERSION = "2026-12-ai-review-v1";

export interface AiMessage {
  role: "system" | "user";
  content: string;
}

export interface AiReviewPayload {
  url: string | null;
  host: string | null;
  auditedAt: string;
  score: {
    overall: number;
    grade: string;
    confidence: number;
    categories: Array<{ category: string; score: number | null; weight: number }>;
  };
  detection: {
    shopify: boolean;
    theme: string | null;
    apps: string[];
    trackers: string[];
  };
  issues: Array<{
    id: string;
    category: string;
    title: string;
    status: string;
    impact: string;
    summary: string;
    recommendation: string | null;
    evidence: EvidenceItem[];
  }>;
  skippedChecks: number;
  promptVersion: string;
}

const IMPACT_ORDER: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

/**
 * Builds the exact, non-PII payload that may leave the device for an AI review.
 * Raw HTML, page copy, images and form data are never included.
 */
export function buildAiReviewPayload(report: AuditReport): AiReviewPayload {
  const issues = report.checks
    .filter((check): check is AuditCheckResult & { status: "warn" | "fail" } => check.status === "warn" || check.status === "fail")
    .sort((a, b) => {
      const impactDelta = (IMPACT_ORDER[b.impact] ?? 0) - (IMPACT_ORDER[a.impact] ?? 0);
      if (impactDelta !== 0) return impactDelta;
      const statusDelta = (b.status === "fail" ? 1 : 0) - (a.status === "fail" ? 1 : 0);
      if (statusDelta !== 0) return statusDelta;
      return b.weight - a.weight;
    })
    .slice(0, 14)
    .map((check) => ({
      id: check.id,
      category: check.category,
      title: check.title,
      status: check.status,
      impact: check.impact,
      summary: truncate(check.summary, 260),
      recommendation: check.recommendation ? truncate(check.recommendation, 260) : null,
      evidence: check.evidence.slice(0, 3).map((item) => ({
        label: truncate(item.label, 60),
        value: truncate(item.value, 140),
      })),
    }));
  return {
    url: redactUrl(report.url),
    host: report.host,
    auditedAt: report.auditedAt,
    score: {
      overall: report.score.overall,
      grade: report.score.grade,
      confidence: report.score.confidence,
      categories: report.score.categories.map((category) => ({
        category: category.category,
        score: category.score,
        weight: category.weight,
      })),
    },
    detection: {
      shopify: report.detection.detected,
      theme: report.detection.theme.name,
      apps: report.detection.apps.map((app) => app.name),
      trackers: report.detection.trackers.map((tracker) => tracker.name),
    },
    issues,
    skippedChecks: report.checks.filter((check) => check.status === "skip").length,
    promptVersion: AI_REVIEW_PROMPT_VERSION,
  };
}

export function buildAiReviewMessages(report: AuditReport): AiMessage[] {
  const payload = buildAiReviewPayload(report);
  const system =
    "You are a senior Shopify storefront auditor. You receive only non-PII check results from an automated audit. " +
    "Be specific, practical and honest. Never invent metrics that are not in the payload. Keep the review under 220 words. " +
    "Format with a short opening paragraph, then 'Top priorities' as a numbered list of at most 4 items, then one sentence on the expected impact.";
  const user = [
    "Write a prioritized storefront review for this audit payload. Mention the grade and the most important fixes for a Shopify merchant.",
    "Audit payload (JSON):",
    JSON.stringify(payload),
  ].join("\n\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function resolveEndpoint(provider: AiProvider, endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("AI endpoint must be a valid http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("AI endpoint must use http:// or https://.");
  }
  if (provider === "ollama") {
    return /\/api\/chat$/i.test(trimmed) ? trimmed : `${trimmed}/api/chat`;
  }
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

function extractText(provider: AiProvider, data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  if (provider === "ollama") {
    const message = record.message as { content?: unknown } | undefined;
    if (typeof message?.content === "string") return message.content.trim();
    if (typeof record.response === "string") return record.response.trim();
    return "";
  }
  const choices = record.choices as Array<{ message?: { content?: unknown } }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : ""))
      .join("")
      .trim();
  }
  return "";
}

/**
 * Privacy-first AI review client. Works with a local Ollama model or any
 * OpenAI-compatible endpoint. No SDK dependency; callers inject fetchImpl in
 * tests. The payload is built by buildAiReviewMessages() and never includes
 * raw HTML or page copy.
 */
export async function requestAiReview(report: AuditReport, config: AiReviewConfig): Promise<AiReviewResult> {
  const fetchImpl = config.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchImpl) throw new Error("No fetch implementation is available for AI reviews.");
  if (!config.model || !config.model.trim()) throw new Error("An AI model name is required.");
  const url = resolveEndpoint(config.provider, config.endpoint);
  const messages = buildAiReviewMessages(report);
  const timeoutMs = config.timeoutMs ?? 45_000;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const startedAt = Date.now();
  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
    const body =
      config.provider === "ollama"
        ? {
            model: config.model,
            messages,
            stream: false,
            options: { temperature: config.temperature ?? 0.2 },
          }
        : {
            model: config.model,
            messages,
            temperature: config.temperature ?? 0.2,
            max_tokens: config.maxTokens ?? 500,
          };
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller?.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error(`AI review timed out after ${Math.round(timeoutMs / 1000)}s.`);
      }
      throw new Error(`Could not reach the AI endpoint: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      let detail = "";
      try {
        detail = truncate((await response.text()).replace(/\s+/g, " "), 200);
      } catch {
        detail = "";
      }
      throw new Error(`AI endpoint returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new Error("AI endpoint returned a non-JSON response.");
    }
    const text = extractText(config.provider, data);
    if (!text) throw new Error("AI endpoint returned an empty review.");
    return {
      provider: config.provider,
      model: config.model,
      text,
      durationMs: Math.max(0, Date.now() - startedAt),
      generatedAt: new Date().toISOString(),
      promptVersion: AI_REVIEW_PROMPT_VERSION,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function redactTextForAi(value: string): string {
  return truncate(value.replace(/\s+/g, " ").trim(), 200);
}
