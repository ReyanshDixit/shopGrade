import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { resetEnvCache } from "@/lib/env";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "42b6eb80-b1fd-4c91-b053-cd004f4e5500" }) }) }));
vi.mock("@/lib/auth/session", () => ({ getSessionUser: vi.fn(async () => null), getCartToken: vi.fn(async () => null) }));
vi.mock("@/lib/db", () => ({ db: () => ({}) }));
vi.mock("@/lib/ai/grade/provider", () => ({ chatWithAgentProvider: vi.fn(async () => null) }));
vi.mock("@/lib/services/search-service", () => ({ resolveCategorySlugs: vi.fn(async () => ["electronics"]) }));
vi.mock("@/lib/search/hybrid-search", () => ({ hybridSearchProducts: vi.fn(async () => ({
  hits: [], intent: { categoryPath: "electronics" }, embeddingUsed: false, backend: "lexical",
})) }));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => undefined) }));

import { POST as agentPost } from "@/app/api/agent/route";
import { POST as assistantPost } from "@/app/api/assistant/route";
import { chatWithAgentProvider } from "@/lib/ai/grade/provider";
import { enforceRateLimit } from "@/lib/rate-limit";

const provider = vi.mocked(chatWithAgentProvider);
const rateLimit = vi.mocked(enforceRateLimit);
function request(path: string, message: string) {
  return new NextRequest("http://localhost:3000" + path, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ message, history: [{ role: "assistant", content: "Order SG-PRIVATE-123456 belongs to Alice." }] }),
  });
}
beforeEach(() => {
  vi.stubEnv("AGENT_PROVIDER", "nvidia");
  vi.stubEnv("NVIDIA_API_KEY", "synthetic-test-only");
  vi.stubEnv("AGENT_LLM_ENABLED", "true");
  resetEnvCache();
  vi.clearAllMocks();
});
afterEach(() => { vi.unstubAllEnvs(); resetEnvCache(); });

describe("both Grade API routes", () => {
  for (const [path, post] of [["/api/agent", agentPost], ["/api/assistant", assistantPost]] as const) {
    it(`${path} refuses off-topic and credential-bearing prompts before a provider call`, async () => {
      const refused = await post(request(path, "Create a Python file for my shoes"));
      const refusedBody = await refused.json();
      expect(refused.status).toBe(200);
      expect(refusedBody.intent).toBe("fallback");
      expect(refusedBody.toolCalls).toEqual([]);
      const secret = await post(request(path, "my OTP is 123456"));
      const secretBody = await secret.json();
      expect(secretBody.reply).not.toContain("123456");
      expect(secretBody.toolCalls).toEqual([]);
      expect(provider).not.toHaveBeenCalled();
      expect(rateLimit).toHaveBeenCalledWith(expect.objectContaining({ key: expect.stringMatching(/^agent:/), limit: 20 }));
    });

    it(`${path} provides only canonical catalog filters, never raw message or private history`, async () => {
      const response = await post(request(path, "Show headphones from alice@example.test"));
      expect(response.status).toBe(200);
      expect(provider).toHaveBeenCalledTimes(1);
      const payload = JSON.stringify(provider.mock.calls[0]?.slice(0, 2));
      expect(payload).not.toContain("alice@example.test");
      expect(payload).not.toContain("SG-PRIVATE-123456");
      expect(provider.mock.calls[0]?.[1].map((tool) => tool.function.name)).toEqual(["search_products"]);
      expect((await response.json()).aiGenerated).toBe(false);
    });
  }
});
