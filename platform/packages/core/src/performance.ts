import type { RuntimeProbe } from "./types";
import { normalizeHost, parseUrlSafe } from "./utils";

export interface PerformanceEntryLike {
  entryType?: string;
  name?: string;
  startTime?: number;
  duration?: number;
  value?: number;
  hadRecentInput?: boolean;
  renderTime?: number;
  loadTime?: number;
  initiatorType?: string;
  transferSize?: number;
  encodedBodySize?: number;
  decodedBodySize?: number;
  responseStart?: number;
  fetchStart?: number;
  domContentLoadedEventEnd?: number;
  loadEventEnd?: number;
}

export interface PerformanceObserverEntryListLike {
  getEntries(): PerformanceEntryLike[];
}

export interface PerformanceObserverLike {
  observe(options: { entryTypes?: string[]; type?: string; buffered?: boolean }): void;
  disconnect(): void;
}

export type PerformanceObserverCtor = new (
  callback: (list: PerformanceObserverEntryListLike, observer: PerformanceObserverLike) => void,
  options?: unknown,
) => PerformanceObserverLike;

export interface PerformanceObserverEnv {
  PerformanceObserver?: PerformanceObserverCtor;
}

export const DEFAULT_OBSERVED_ENTRY_TYPES = [
  "largest-contentful-paint",
  "layout-shift",
  "longtask",
  "resource",
  "navigation",
  "paint",
] as const;

export interface PerformanceTrackerOptions {
  siteHost?: string | null;
}

/**
 * Pure performance timeline collector. It consumes PerformanceEntry-compatible
 * objects and never touches window/performance globals, so the same logic runs
 * in a Chrome service worker, a Firefox event page, a Node CLI or a test.
 */
export class PerformanceTracker {
  private lcpMs: number | null = null;
  private lcpElement: RuntimeProbe["lcpElement"];
  private cls = 0;
  private hasCls = false;
  private longTaskMs = 0;
  private longTaskCount = 0;
  private inpMs: number | null = null;
  private resources: RuntimeProbe["resources"];
  private navigation: RuntimeProbe["navigation"];
  private readonly siteHost: string | null;

  constructor(options: PerformanceTrackerOptions = {}) {
    this.siteHost = options.siteHost ?? null;
  }

  ingest(entries: readonly PerformanceEntryLike[]): void {
    for (const entry of entries) {
      const type = entry.entryType ?? "";
      if (type === "largest-contentful-paint") {
        const timing = entry.renderTime && entry.renderTime > 0 ? entry.renderTime : entry.startTime ?? 0;
        if (this.lcpMs === null || timing > this.lcpMs) {
          this.lcpMs = timing;
          const element = (entry as PerformanceEntryLike & { element?: { tagName?: string; src?: string } }).element;
          if (element) {
            this.lcpElement = {
              tagName: element.tagName ? String(element.tagName).toLowerCase() : undefined,
              src: typeof element.src === "string" ? element.src : undefined,
            };
          }
        }
      } else if (type === "layout-shift") {
        if (!entry.hadRecentInput && typeof entry.value === "number" && Number.isFinite(entry.value)) {
          this.cls += Math.max(0, entry.value);
          this.hasCls = true;
        }
      } else if (type === "longtask") {
        const duration = typeof entry.duration === "number" && Number.isFinite(entry.duration) ? entry.duration : 0;
        this.longTaskMs += Math.max(0, duration);
        this.longTaskCount += 1;
      } else if (type === "first-input") {
        if (typeof entry.duration === "number") this.inpMs = Math.max(this.inpMs ?? 0, entry.duration);
      } else if (type === "resource") {
        const current = this.resources ?? { count: 0, transferSizeBytes: 0, thirdPartyCount: 0 };
        current.count += 1;
        current.transferSizeBytes += Math.max(0, entry.transferSize ?? entry.encodedBodySize ?? 0);
        const host = parseUrlSafe(entry.name)?.hostname ?? null;
        if (host && this.siteHost && normalizeHost(host) !== normalizeHost(this.siteHost)) {
          current.thirdPartyCount = (current.thirdPartyCount ?? 0) + 1;
        }
        this.resources = current;
      } else if (type === "navigation") {
        const start = entry.fetchStart ?? 0;
        this.navigation = {
          ttfbMs: typeof entry.responseStart === "number" ? Math.max(0, entry.responseStart - start) : undefined,
          domContentLoadedMs: typeof entry.domContentLoadedEventEnd === "number" ? entry.domContentLoadedEventEnd : undefined,
          loadMs: typeof entry.loadEventEnd === "number" ? entry.loadEventEnd : undefined,
        };
      }
    }
  }

  snapshot(): RuntimeProbe {
    const probe: RuntimeProbe = {};
    if (this.lcpMs !== null) probe.lcpMs = Math.round(this.lcpMs);
    if (this.hasCls) probe.cls = Math.round(this.cls * 1000) / 1000;
    if (this.longTaskCount > 0) {
      probe.longTaskCount = this.longTaskCount;
      probe.longTaskMs = Math.round(this.longTaskMs);
      probe.tbtMs = Math.max(0, Math.round(this.longTaskMs - (this.longTaskCount - 1) * 50));
    }
    if (this.inpMs !== null) probe.inpMs = Math.round(this.inpMs);
    if (this.resources) probe.resources = { ...this.resources };
    if (this.navigation) probe.navigation = { ...this.navigation };
    if (this.lcpElement) probe.lcpElement = { ...this.lcpElement };
    return probe;
  }

  reset(): void {
    this.lcpMs = null;
    this.lcpElement = undefined;
    this.cls = 0;
    this.hasCls = false;
    this.longTaskMs = 0;
    this.longTaskCount = 0;
    this.inpMs = null;
    this.resources = undefined;
    this.navigation = undefined;
  }
}

export interface PerformanceObservation {
  supported: boolean;
  stop(): void;
}

/**
 * Attaches a tracker to an injected PerformanceObserver constructor. Nothing
 * in this module references globals; callers pass window.PerformanceObserver
 * (extension content script) or omit it in Node.
 */
export function observePerformance(
  env: PerformanceObserverEnv,
  tracker: PerformanceTracker,
  options: { entryTypes?: readonly string[]; buffered?: boolean } = {},
): PerformanceObservation {
  const Observer = env.PerformanceObserver;
  if (!Observer) return { supported: false, stop: () => undefined };
  let observer: PerformanceObserverLike | null = null;
  try {
    observer = new Observer((list) => {
      try {
        tracker.ingest(list.getEntries());
      } catch {
        // A malformed entry must never break the host page.
      }
    });
    observer.observe({
      entryTypes: [...(options.entryTypes ?? DEFAULT_OBSERVED_ENTRY_TYPES)],
      buffered: options.buffered ?? true,
    });
  } catch {
    try {
      observer?.disconnect();
    } catch {
      // ignore
    }
    return { supported: false, stop: () => undefined };
  }
  return {
    supported: true,
    stop: () => {
      try {
        observer?.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

