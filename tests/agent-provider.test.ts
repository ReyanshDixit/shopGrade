import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import {
  chatWithAgentProvider,
  checkAgentProviderHealth,
  resolveAgentProvider,
  type AgentProviderConfig,
} from "@/lib/ai/grade/provider";
import { GRADE_TOOL_DEFINITIONS, executeGradeTool } from "@/lib/ai/grade/tools";

vi.mock("@prisma/client", () => ({
  Prisma: { sql: (s: TemplateStringsArray, ...v: unknown[]) => ({ s, v }), join: (v: unknown[]) => v, empty: {} },
  PrismaClient: class { $connect() {} $disconnect() {} },
}));
const messages = [{ role: "user" as const, content: "show me boys t-shirts" }];

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("Grade provider abstraction", () => {
  it("resolves ollama by default and openrouter/nvidia from env", () => {
    vi.stubEnv("AGENT_PROVIDER", "openrouter");
    vi.stubEnv("OPENROUTER_API_KEY", "or-test-key");
    vi.stubEnv("OPENROUTER_MODEL", "qwen/qwen-2.5-7b-instruct");
    resetEnvCache();
    expect(resolveAgentProvider()).toMatchObject({
      name: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "qwen/qwen-2.5-7b-instruct",
      configured: true,
    });

    vi.stubEnv("AGENT_PROVIDER", "nvidia");
    vi.stubEnv("NVIDIA_API_KEY", "nv-test-key");
    resetEnvCache();
    expect(resolveAgentProvider()).toMatchObject({
      name: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      configured: true,
    });

    vi.stubEnv("AGENT_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://localhost:11434/");
    resetEnvCache();
    expect(resolveAgentProvider()).toMatchObject({
      name: "ollama",
      baseUrl: "http://localhost:11434",
      model: "qwen2.5:7b-instruct",
      configured: true,
    });
  });

  it("calls OpenRouter chat completions with bearer auth and parses tool calls", async () => {
    const config: AgentProviderConfig = {
      name: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "qwen/qwen-2.5-7b-instruct",
      apiKey: "or-test-key",
      timeoutMs: 5_000,
      configured: true,
    };
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: "",
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "list_user_orders", arguments: '{"limit":3}' },
                },
              ],
            },
          },
        ],
      }),
    );
    const message = await chatWithAgentProvider(messages, GRADE_TOOL_DEFINITIONS, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      config,
    });
    expect(message?.tool_calls?.[0]).toMatchObject({
      id: "call_1",
      function: { name: "list_user_orders" },
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer or-test-key");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("qwen/qwen-2.5-7b-instruct");
    expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toContain(
      "list_user_orders",
    );
  });

  it("returns null for unconfigured provider and HTTP failure (deterministic fallback)", async () => {
    const unconfigured: AgentProviderConfig = {
      name: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: "meta/llama-3.1-8b-instruct",
      apiKey: null,
      timeoutMs: 5_000,
      configured: false,
    };
    const fetchImpl = vi.fn(async () => jsonResponse({}, 500));
    expect(
      await chatWithAgentProvider(messages, GRADE_TOOL_DEFINITIONS, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        config: unconfigured,
      }),
    ).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();

    expect(
      await chatWithAgentProvider(messages, GRADE_TOOL_DEFINITIONS, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        config: { ...unconfigured, apiKey: "nv-test-key", configured: true },
      }),
    ).toBeNull();
  });

  it("health check hits /models with auth and never returns the key", async () => {
    const config: AgentProviderConfig = {
      name: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: "meta/llama-3.1-8b-instruct",
      apiKey: "nv-secret-key",
      timeoutMs: 5_000,
      configured: true,
    };
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [] }));
    const health = await checkAgentProviderHealth({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      config,
    });
    expect(health).toMatchObject({ provider: "nvidia", configured: true, ok: true });
    expect(JSON.stringify(health)).not.toContain("nv-secret-key");
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://integrate.api.nvidia.com/v1/models",
    );

    const missing = await checkAgentProviderHealth({
      config: { ...config, apiKey: null, configured: false },
    });
    expect(missing).toMatchObject({ ok: false, configured: false });
    expect(missing.detail).toContain("NVIDIA_API_KEY");
  });
});

describe("list_user_orders tool", () => {
  it("is defined and refuses guests", async () => {
    expect(GRADE_TOOL_DEFINITIONS.map((definition) => definition.function.name)).toContain(
      "list_user_orders",
    );
    const result = await executeGradeTool("list_user_orders", {}, { user: null });
    expect(result).toMatchObject({ ok: false, error: "Sign in to view your orders" });
  });
});
