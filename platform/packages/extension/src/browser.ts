import type { StorageAreaLike, StorageMeta } from "./storage";

export interface ExtensionTab {
  id?: number;
  url?: string;
  title?: string;
  windowId?: number;
}

export interface RuntimeMessageSender {
  id?: string;
  url?: string;
  tab?: ExtensionTab;
}

export type RuntimeMessageListener = (
  message: unknown,
  sender: RuntimeMessageSender,
  sendResponse: (response: unknown) => void,
) => boolean | void;

export interface BrowserApi {
  runtime: {
    getURL(path: string): string;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: {
      addListener(listener: RuntimeMessageListener): void;
    };
    onInstalled?: {
      addListener(listener: () => void): void;
    };
    lastError?: { message?: string };
  };
  storage: {
    local: StorageAreaLike;
  };
  tabs: {
    query(query: { active?: boolean; currentWindow?: boolean }): Promise<ExtensionTab[]>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
    create(properties: { url: string; active?: boolean }): Promise<unknown>;
  };
  scripting: {
    executeScript(injection: { target: { tabId: number }; files: string[] }): Promise<unknown>;
  };
}

interface ExtensionGlobals {
  browser?: BrowserApi;
  chrome?: BrowserApi;
}

/**
 * Firefox exposes promise-based `browser.*`; Chromium exposes `chrome.*`.
 * Feature-detect at call time so the same code runs in both engines and in
 * service workers / event pages / extension pages.
 */
export function getBrowserApi(): BrowserApi {
  const scope = globalThis as unknown as ExtensionGlobals;
  const api = scope.browser ?? scope.chrome;
  if (!api || !api.runtime || !api.storage) {
    throw new Error("ShopGrade extension APIs are not available in this context.");
  }
  return api;
}

export function hasBrowserApi(): boolean {
  const scope = globalThis as unknown as ExtensionGlobals;
  return Boolean((scope.browser ?? scope.chrome)?.runtime);
}

export function messageFromError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

export function isMeta(value: unknown): value is StorageMeta {
  return typeof value === "object" && value !== null && "version" in value;
}
