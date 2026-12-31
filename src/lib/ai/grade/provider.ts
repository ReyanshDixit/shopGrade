import { getEnv, type AppEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { GradeToolDefinition } from "./tools";

/**
 * Multi-model inference for Grade.
 *
 * AGENT_PROVIDER selects the chat backend:
 * - ollama (default): local Ollama native /api/chat, no key required.
 * - openrouter: OpenAI-compatible https://openrouter.ai/api/v1/chat/completions
 * - nvidia: OpenAI-compatible NVIDIA NIM https://integrate.api.nvidia.com/v1
 *
 * Keys come only from the environment (OPENROUTER_API_KEY / NVIDIA_API_KEY)
 * and are never logged or returned. Any failure returns null so the caller
 * falls back to Grade's grounded deterministic tool loop.
 */

export type AgentProviderName = "ollama" | "openrouter" | "nvidia";

export interface AgentProviderConfig {
  name: AgentProviderName;
  baseUrl: string;
  model: string;
  apiKey: string | null;
  timeoutMs: number;
  configured: boolean;
}

export interface AgentToolCall {
  id: string;
  function: { name: string; arguments: Record<string, unknown> | string };
}

export interface AgentChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: AgentToolCall[];
  tool_name?: string;
  tool_call_id?: string;
}

export interface AgentProviderHealth {
  provider: AgentProviderName;
  model: string;
  configured: boolean;
  ok: boolean;
  detail: string;
}

const DEFAULTS: Record<Exclude<AgentProviderName, "ollama">, { baseUrl: string; model: string }> = {
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "qwen/qwen-2.5-7b-instruct" },
  nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1", model: "meta/llama-3.1-8b-instruct" },
};

export function resolveAgentProvider(env: AppEnv = getEnv()): AgentProviderConfig {
  const name = env.AGENT_PROVIDER;
  if (name === "ollama") {
    return {
      name,
      baseUrl: (env.OLLAMA_BASE_URL ?? "").replace(/\/+$/, ""),
      model: env.OLLAMA_CHAT_MODEL,
      apiKey: null,
      timeoutMs: env.AGENT_TIMEOUT_MS ?? env.OLLAMA_TIMEOUT_MS,
      configured: Boolean(env.OLLAMA_BASE_URL),
    };
  }
  const apiKey = (name === "openrouter" ? env.OPENROUTER_API_KEY : env.NVIDIA_API_KEY) ?? null;
  const baseUrl = (
    (name === "openrouter" ? env.OPENROUTER_BASE_URL : env.NVIDIA_BASE_URL) ?? DEFAULTS[name].baseUrl
  ).replace(/\/+$/, "");
  const model =
    (name === "openrouter" ? env.OPENROUTER_MODEL : env.NVIDIA_MODEL) ?? DEFAULTS[name].model;
  return {
    name,
    baseUrl,
    model,
    apiKey,
    timeoutMs: env.AGENT_TIMEOUT_MS ?? env.OLLAMA_TIMEOUT_MS,
    configured: Boolean(apiKey),
  };
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function toOpenAiMessages(messages: AgentChatMessage[]): Record<string, unknown>[] {
  return messages.map((message) => {
    if (message.role === "assistant" && message.tool_calls?.length) {
      return {
        role: "assistant",
        content: message.content || null,
        tool_calls: message.tool_calls.map((call) => ({
          id: call.id,
          type: "function",
          function: {
            name: call.function.name,
            arguments:
              typeof call.function.arguments === "string"
                ? call.function.arguments
                : JSON.stringify(call.function.arguments ?? {}),
          },
        })),
      };
    }
    if (message.role === "tool") {
      return {
        role: "tool",
        tool_call_id: message.tool_call_id ?? message.tool_name ?? "tool",
        content: message.content,
      };
    }
    return { role: message.role, content: message.content };
  });
}

interface OpenAiToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
}

function normalizeOpenAiMessage(payload: unknown): AgentChatMessage | null {
  const choice = (payload as { choices?: { message?: { content?: unknown; tool_calls?: OpenAiToolCall[] } }[] })
    ?.choices?.[0]?.message;
  if (!choice) return null;
  const toolCalls = (choice.tool_calls ?? [])
    .filter((call) => call.function?.name)
    .map((call, index) => ({
      id: call.id ?? `call_${index}`,
      function: { name: call.function!.name!, arguments: call.function?.arguments ?? "{}" },
    }));
  return {
    role: "assistant",
    content: typeof choice.content === "string" ? choice.content : "",
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  };
}

function normalizeOllamaMessage(payload: unknown): AgentChatMessage | null {
  const message = (payload as { message?: { content?: unknown; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] } })
    ?.message;
  if (!message) return null;
  const toolCalls = (message.tool_calls ?? [])
    .filter((call) => call.function?.name)
    .map((call, index) => ({
      id: `call_${index}`,
      function: {
        name: call.function!.name!,
        arguments: (call.function?.arguments ?? {}) as Record<string, unknown> | string,
      },
    }));
  return {
    role: "assistant",
    content: typeof message.content === "string" ? message.content : "",
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
  };
}

/**
 * One chat round against the configured provider. Returns the normalized
 * assistant message, or null on unconfigured provider / HTTP / network /
 * malformed response so Grade falls back deterministically.
 */
export async function chatWithAgentProvider(
  messages: AgentChatMessage[],
  tools: GradeToolDefinition[],
  options: { fetchImpl?: typeof fetch; config?: AgentProviderConfig } = {},
): Promise<AgentChatMessage | null> {
  const config = options.config ?? resolveAgentProvider();
  if (!config.configured) return null;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  try {
    if (config.name === "ollama") {
      const response = await fetchWithTimeout(
        fetchImpl,
        `${config.baseUrl}/api/chat`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: config.model,
            stream: false,
            options: { temperature: 0.1 },
            messages: messages.map(({ role, content, tool_calls, tool_name }) => ({
              role,
              content,
              ...(tool_calls ? { tool_calls } : {}),
              ...(tool_name ? { tool_name } : {}),
            })),
            tools,
          }),
        },
        config.timeoutMs,
      );
      if (!response.ok) return null;
      return normalizeOllamaMessage(await response.json());
    }
    const response = await fetchWithTimeout(
      fetchImpl,
      `${config.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.1,
          messages: toOpenAiMessages(messages),
          tools,
          tool_choice: "auto",
        }),
      },
      config.timeoutMs,
    );
    if (!response.ok) return null;
    return normalizeOpenAiMessage(await response.json());
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), provider: config.name },
      "Grade provider chat failed; using deterministic tool loop",
    );
    return null;
  }
}

/** Lightweight reachability + credential check; never exposes the API key. */
export async function checkAgentProviderHealth(
  options: { fetchImpl?: typeof fetch; config?: AgentProviderConfig } = {},
): Promise<AgentProviderHealth> {
  const config = options.config ?? resolveAgentProvider();
  const base = { provider: config.name, model: config.model, configured: config.configured };
  if (!config.configured) {
    return {
      ...base,
      ok: false,
      detail:
        config.name === "ollama"
          ? "OLLAMA_BASE_URL is not set"
          : `${config.name === "openrouter" ? "OPENROUTER_API_KEY" : "NVIDIA_API_KEY"} is not set`,
    };
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  try {
    const url = config.name === "ollama" ? `${config.baseUrl}/api/tags` : `${config.baseUrl}/models`;
    const response = await fetchWithTimeout(
      fetchImpl,
      url,
      {
        method: "GET",
        headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
      },
      Math.min(config.timeoutMs, 5_000),
    );
    return {
      ...base,
      ok: response.ok,
      detail: response.ok ? "reachable" : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      detail: error instanceof Error ? error.message : "unreachable",
    };
  }
}
