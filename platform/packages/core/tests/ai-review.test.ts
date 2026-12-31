import { describe, expect, it, vi } from "vitest";
import {
  AI_REVIEW_PROMPT_VERSION,
  buildAiReviewMessages,
  buildAiReviewPayload,
  redactTextForAi,
  requestAiReview,
  runAudit,
} from "../src/index";
import { GOOD_PROBE, GOOD_SHOPIFY_HTML, GOOD_URL, PROBLEM_PROBE, PROBLEM_SHOPIFY_HTML, PROBLEM_URL } from "./fixtures";

describe("AI review payload", () => {
  it("includes only redacted, structured findings and never raw HTML or page copy", () => {
    const report = runAudit({ url: `${PROBLEM_URL}?email=shopper@example.com`, html: PROBLEM_SHOPIFY_HTML, probe: PROBLEM_PROBE });
    const payload = buildAiReviewPayload(report);
    expect(payload.url).toBe(PROBLEM_URL);
    expect(payload.issues.length).toBeGreaterThan(0);
    expect(payload.issues.length).toBeLessThanOrEqual(14);
    expect(payload.issues.every((issue) => issue.status === "warn" || issue.status === "fail")).toBe(true);
    expect(payload.issues[0]?.impact).toBe("high");
    expect(payload.skippedChecks).toBe(report.checks.filter((check) => check.status === "skip").length);
    expect(payload.promptVersion).toBe(AI_REVIEW_PROMPT_VERSION);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("<html");
    expect(serialized).not.toContain("Big savings this week");
    expect(serialized).not.toContain("shopper@example.com");
    expect(serialized).not.toContain("window.Shopify");
  });

  it("orders issues by impact, fail status and weight", () => {
    const report = runAudit({ url: PROBLEM_URL, html: PROBLEM_SHOPIFY_HTML, probe: PROBLEM_PROBE });
    const payload = buildAiReviewPayload(report);
    const impactRank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
    for (let index = 1; index < payload.issues.length; index += 1) {
      const previous = payload.issues[index - 1]!;
      const current = payload.issues[index]!;
      const prevRank = impactRank[previous.impact] ?? 0;
      const currRank = impactRank[current.impact] ?? 0;
      expect(prevRank).toBeGreaterThanOrEqual(currRank);
    }
  });

  it("builds system and user messages containing the payload", () => {
    const report = runAudit({ url: GOOD_URL, html: GOOD_SHOPIFY_HTML, probe: GOOD_PROBE });
    const messages = buildAiReviewMessages(report);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain('"promptVersion"');
  });

  it("truncates helper text safely", () => {
    expect(redactTextForAi("  hello   world  ")).toBe("hello world");
    expect(redactTextForAi("x".repeat(500)).length).toBeLessThanOrEqual(200);
  });
});

describe("requestAiReview", () => {
  const report = runAudit({ url: GOOD_URL, html: GOOD_SHOPIFY_HTML, probe: GOOD_PROBE });

  it("calls Ollama /api/chat and parses the review", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { model: string; messages: unknown[]; stream: boolean };
      expect(body.model).toBe("llama3.1:8b");
      expect(body.messages).toHaveLength(2);
      expect(body.stream).toBe(false);
      return new Response(JSON.stringify({ message: { role: "assistant", content: "  Solid storefront. Fix LCP next.  " } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const result = await requestAiReview(report, {
      provider: "ollama",
      endpoint: "http://localhost:11434/",
      model: "llama3.1:8b",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("http://localhost:11434/api/chat");
    expect(result.text).toBe("Solid storefront. Fix LCP next.");
    expect(result.provider).toBe("ollama");
    expect(result.model).toBe("llama3.1:8b");
    expect(result.promptVersion).toBe(AI_REVIEW_PROMPT_VERSION);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("calls an OpenAI-compatible endpoint with bearer auth and parses content", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.authorization).toBe("Bearer sk-test");
      const body = JSON.parse(String(init?.body)) as { max_tokens: number; temperature: number };
      expect(body.max_tokens).toBe(500);
      expect(body.temperature).toBe(0.2);
      return new Response(JSON.stringify({ choices: [{ message: { content: "Prioritize product schema." } }] }), {
        status: 200,
      });
    });
    const result = await requestAiReview(report, {
      provider: "openai",
      endpoint: "https://api.example.com/v1",
      model: "gpt-4o-mini",
      apiKey: "sk-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://api.example.com/v1/chat/completions");
    expect(result.text).toBe("Prioritize product schema.");
    expect(result.provider).toBe("openai");
  });

  it("rejects invalid endpoints and missing model before calling fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(
      requestAiReview(report, {
        provider: "openai",
        endpoint: "file:///etc/passwd",
        model: "x",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/http:\/\/ or https:\/\//);
    await expect(
      requestAiReview(report, {
        provider: "ollama",
        endpoint: "http://localhost:11434",
        model: " ",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/model name/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("surfaces HTTP errors, non-JSON bodies, empty reviews and network failures", async () => {
    const config = (fetchImpl: typeof fetch) => ({
      provider: "ollama" as const,
      endpoint: "http://localhost:11434",
      model: "llama3.1:8b",
      fetchImpl,
    });
    const httpError = vi.fn(async () => new Response("model not found", { status: 404 }));
    await expect(requestAiReview(report, config(httpError as unknown as typeof fetch))).rejects.toThrow(
      /HTTP 404: model not found/,
    );
    const nonJson = vi.fn(async () => new Response("<html>oops</html>", { status: 200 }));
    await expect(requestAiReview(report, config(nonJson as unknown as typeof fetch))).rejects.toThrow(/non-JSON/);
    const empty = vi.fn(async () => new Response(JSON.stringify({ message: { content: "   " } }), { status: 200 }));
    await expect(requestAiReview(report, config(empty as unknown as typeof fetch))).rejects.toThrow(/empty review/);
    const networkError = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    await expect(requestAiReview(report, config(networkError as unknown as typeof fetch))).rejects.toThrow(
      /Could not reach the AI endpoint: ECONNREFUSED/,
    );
  });
});
