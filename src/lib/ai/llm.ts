import { getEnv, isAiConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { AssistantIntent } from "@/lib/ai/types";
import { findUngroundedClaims } from "@/lib/ai/grade/grounding";

export interface LlmConfig {
  baseUrl?: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
}

export interface LlmRewriteOptions {
  disabled?: boolean;
  fetchImpl?: typeof fetch;
  config?: Partial<LlmConfig>;
}

export interface LlmRewriteInput {
  message: string;
  intent: AssistantIntent;
  facts: string;
  draftReply: string;
}

export interface LlmRewriteResult {
  text: string;
  aiGenerated: boolean;
}

const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
const MAX_REPLY_LENGTH = 900;

/**
 * Builds an OpenAI-compatible chat completions URL from a configurable base.
 * - `https://api.openai.com/v1` -> `.../v1/chat/completions`
 * - `http://localhost:11434` -> `http://localhost:11434/v1/chat/completions`
 * - a full `.../chat/completions` URL is used as-is.
 */
export function buildChatCompletionsUrl(baseUrl?: string): string {
  const base = (baseUrl?.trim() || DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(base)) return base;
  let pathname = "";
  try {
    pathname = new URL(base).pathname.replace(/\/+$/, "");
  } catch {
    pathname = "";
  }
  if (!pathname) return `${base}/v1/chat/completions`;
  return `${base}/chat/completions`;
}

function extractCurrencyAmounts(text: string): string[] {
  const amounts: string[] = [];
  const pattern = /(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\.\d+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    amounts.push(match[1]!.replace(/,/g, "").replace(/\.0+$/, ""));
  }
  return amounts;
}

function extractOrderNumbers(text: string): string[] {
  return [...text.matchAll(/\bSG-[A-Z0-9]{2,}-[A-Z0-9]{2,}\b/g)].map((match) => match[0]);
}

/**
 * Rejects LLM output that invents amounts, order numbers, percentages,
 * durations, dates, URLs or email addresses not present in the grounded facts.
 * Product cards, policy citations and orders shown in the UI are always
 * deterministic regardless of this check.
 */
export function validateGroundedReply(text: string, allowedFacts: string): string | null {
  const cleaned = text.replace(/^["'`]+|["'`]+$/g, "").replace(/\r\n/g, "\n").trim();
  if (cleaned.length < 8 || cleaned.length > MAX_REPLY_LENGTH) return null;
  if (/```/.test(cleaned)) return null;
  const allowedAmounts = new Set(extractCurrencyAmounts(allowedFacts));
  for (const amount of extractCurrencyAmounts(cleaned)) {
    if (!allowedAmounts.has(amount)) return null;
  }
  const allowedOrders = new Set(extractOrderNumbers(allowedFacts));
  for (const orderNumber of extractOrderNumbers(cleaned)) {
    if (!allowedOrders.has(orderNumber)) return null;
  }
  // Extended claim checks: percentages, durations, dates, URLs and emails.
  const extendedViolations = findUngroundedClaims(cleaned, allowedFacts).filter(
    (violation) =>
      violation.kind === "percent" ||
      violation.kind === "duration" ||
      violation.kind === "date" ||
      violation.kind === "url" ||
      violation.kind === "email",
  );
  if (extendedViolations.length > 0) return null;
  return cleaned;
}

const SYSTEM_PROMPT = [
  "You are the ShopGrade shopping assistant for an India-focused demo storefront.",
  "Rewrite the DRAFT REPLY into a natural, concise reply (max 110 words) using ONLY the facts in FACTS.",
  "Rules:",
  "- Reply in the same language style as the shopper (English, Hindi or Hinglish).",
  "- Never invent products, prices, discounts, ratings, review counts, stock, policies, timelines, order numbers or links.",
  "- Do not add any rupee amount or order number that is not in FACTS or DRAFT REPLY.",
  "- Do not include URLs unless they appear in FACTS or DRAFT REPLY.",
  "- Do not use emojis, markdown tables, code fences or italics.",
  "- Never ask for passwords, OTPs, UPI PINs, CVV or card numbers.",
  "- Keep a helpful, factual tone; product cards and policy links are shown separately in the UI.",
].join("\n");

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function resolveConfig(options: LlmRewriteOptions): Promise<LlmConfig | null> {
  if (options.config?.model) {
    return {
      baseUrl: options.config.baseUrl,
      apiKey: options.config.apiKey,
      model: options.config.model,
      timeoutMs: options.config.timeoutMs ?? 8_000,
    };
  }
  try {
    if (!isAiConfigured()) return null;
    const env = getEnv();
    if (!env.AI_MODEL) return null;
    return {
      baseUrl: env.AI_BASE_URL,
      apiKey: env.AI_API_KEY,
      model: env.AI_MODEL,
      timeoutMs: env.AI_TIMEOUT_MS,
    };
  } catch {
    return null;
  }
}

/**
 * Optional LLM rewrite of a deterministic, grounded reply. Returns the draft
 * unchanged whenever no provider is configured, the request fails or the
 * output fails grounding validation.
 */
export async function rewriteReplyWithLlm(
  input: LlmRewriteInput,
  options: LlmRewriteOptions = {},
): Promise<LlmRewriteResult> {
  const fallback: LlmRewriteResult = { text: input.draftReply, aiGenerated: false };
  if (options.disabled) return fallback;
  const config = await resolveConfig(options);
  if (!config) return fallback;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return fallback;

  const url = buildChatCompletionsUrl(config.baseUrl);
  const timeoutMs = config.timeoutMs ?? 8_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        max_tokens: 260,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              `INTENT: ${input.intent}`,
              `SHOPPER MESSAGE: ${input.message}`,
              `FACTS:\n${input.facts}`,
              `DRAFT REPLY:\n${input.draftReply}`,
              "Return only the rewritten reply text.",
            ].join("\n\n"),
          },
        ],
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status, url }, "AI provider returned an error; using deterministic reply");
      return fallback;
    }
    const payload: unknown = await response.json();
    const content = isRecord(payload)
      ? (() => {
          const choices = payload.choices;
          if (!Array.isArray(choices) || choices.length === 0) return null;
          const first = choices[0];
          if (!isRecord(first) || !isRecord(first.message)) return null;
          const raw = first.message.content;
          return typeof raw === "string" ? raw : null;
        })()
      : null;
    if (!content) return fallback;
    const validated = validateGroundedReply(content, `${input.facts}\n${input.draftReply}`);
    if (!validated) {
      logger.warn({ intent: input.intent }, "AI reply failed grounding validation; using deterministic reply");
      return fallback;
    }
    return { text: validated, aiGenerated: true };
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "AI provider request failed; using deterministic reply",
    );
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
