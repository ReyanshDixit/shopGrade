import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_OBSERVED_ENTRY_TYPES,
  observePerformance,
  PerformanceTracker,
  type PerformanceEntryLike,
  type PerformanceObserverCtor,
  type PerformanceObserverLike,
} from "../src/index";

describe("PerformanceTracker", () => {
  it("returns an empty probe when nothing has been observed", () => {
    expect(new PerformanceTracker().snapshot()).toEqual({});
  });

  it("keeps the largest LCP entry and captures its element", () => {
    const tracker = new PerformanceTracker();
    tracker.ingest([
      { entryType: "largest-contentful-paint", startTime: 1200, renderTime: 1400, element: { tagName: "IMG", src: "https://cdn.shopify.com/hero.webp" } } as PerformanceEntryLike,
      { entryType: "largest-contentful-paint", startTime: 2600, renderTime: 0, element: { tagName: "H1" } } as PerformanceEntryLike,
      { entryType: "largest-contentful-paint", startTime: 1900, renderTime: 0, element: { tagName: "P" } } as PerformanceEntryLike,
    ]);
    const probe = tracker.snapshot();
    expect(probe.lcpMs).toBe(2600);
    expect(probe.lcpElement).toEqual({ tagName: "h1", src: undefined });
  });

  it("sums CLS only for unexpected shifts", () => {
    const tracker = new PerformanceTracker();
    tracker.ingest([
      { entryType: "layout-shift", value: 0.05, hadRecentInput: false },
      { entryType: "layout-shift", value: 0.2, hadRecentInput: true },
      { entryType: "layout-shift", value: 0.025, hadRecentInput: false },
    ]);
    expect(tracker.snapshot().cls).toBe(0.075);
  });

  it("converts long tasks into TBT-like blocking time and tracks counts", () => {
    const tracker = new PerformanceTracker();
    tracker.ingest([
      { entryType: "longtask", duration: 180 },
      { entryType: "longtask", duration: 90 },
      { entryType: "longtask", duration: 50 },
    ]);
    const probe = tracker.snapshot();
    expect(probe.longTaskCount).toBe(3);
    expect(probe.longTaskMs).toBe(320);
    expect(probe.tbtMs).toBe(320 - (3 - 1) * 50);
  });

  it("aggregates resource entries and counts third-party hosts", () => {
    const tracker = new PerformanceTracker({ siteHost: "shop.example" });
    tracker.ingest([
      { entryType: "resource", name: "https://shop.example/theme.css", transferSize: 40_000 },
      { entryType: "resource", name: "https://cdn.shopify.com/theme.js", transferSize: 120_000 },
      { entryType: "resource", name: "https://static.klaviyo.com/onsite/js/klaviyo.js", transferSize: 80_000 },
      { entryType: "resource", name: "https://www.shop.example/images/hero.webp", encodedBodySize: 200_000 },
    ]);
    const resources = tracker.snapshot().resources;
    expect(resources).toEqual({ count: 4, transferSizeBytes: 440_000, thirdPartyCount: 2 });
  });

  it("derives navigation timings and first-input delay", () => {
    const tracker = new PerformanceTracker();
    tracker.ingest([
      { entryType: "navigation", fetchStart: 10, responseStart: 310, domContentLoadedEventEnd: 1000, loadEventEnd: 1800 },
      { entryType: "first-input", duration: 64 },
    ]);
    const probe = tracker.snapshot();
    expect(probe.navigation).toEqual({ ttfbMs: 300, domContentLoadedMs: 1000, loadMs: 1800 });
    expect(probe.inpMs).toBe(64);
  });

  it("resets all state", () => {
    const tracker = new PerformanceTracker();
    tracker.ingest([{ entryType: "largest-contentful-paint", startTime: 2000 }]);
    expect(tracker.snapshot().lcpMs).toBe(2000);
    tracker.reset();
    expect(tracker.snapshot()).toEqual({});
  });
});

class FakeObserver implements PerformanceObserverLike {
  static instances: FakeObserver[] = [];
  static mode: "ok" | "throwOnObserve" = "ok";
  callback: (list: { getEntries(): PerformanceEntryLike[] }, observer: PerformanceObserverLike) => void;
  observed: Array<{ entryTypes?: string[]; type?: string; buffered?: boolean }> = [];
  disconnected = false;

  constructor(callback: (list: { getEntries(): PerformanceEntryLike[] }, observer: PerformanceObserverLike) => void) {
    this.callback = callback;
    FakeObserver.instances.push(this);
  }

  observe(options: { entryTypes?: string[]; type?: string; buffered?: boolean }): void {
    if (FakeObserver.mode === "throwOnObserve") throw new Error("unsupported entry type");
    this.observed.push(options);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  emit(entries: PerformanceEntryLike[]): void {
    this.callback({ getEntries: () => entries }, this);
  }
}

describe("observePerformance", () => {
  it("observes configured entry types and feeds entries into the tracker", () => {
    FakeObserver.instances = [];
    FakeObserver.mode = "ok";
    const tracker = new PerformanceTracker();
    const observation = observePerformance({ PerformanceObserver: FakeObserver as unknown as PerformanceObserverCtor }, tracker);
    expect(observation.supported).toBe(true);
    const observer = FakeObserver.instances[0]!;
    expect(observer.observed).toEqual([{ entryTypes: [...DEFAULT_OBSERVED_ENTRY_TYPES], buffered: true }]);
    observer.emit([{ entryType: "largest-contentful-paint", startTime: 1800 }]);
    expect(tracker.snapshot().lcpMs).toBe(1800);
    observation.stop();
    expect(observer.disconnected).toBe(true);
  });

  it("returns a no-op observation when PerformanceObserver is unavailable or throws", () => {
    const tracker = new PerformanceTracker();
    const unsupported = observePerformance({}, tracker);
    expect(unsupported.supported).toBe(false);
    unsupported.stop();
    expect(tracker.snapshot()).toEqual({});

    FakeObserver.instances = [];
    FakeObserver.mode = "throwOnObserve";
    const failing = observePerformance({ PerformanceObserver: FakeObserver as unknown as PerformanceObserverCtor }, tracker, {
      entryTypes: ["largest-contentful-paint"],
      buffered: false,
    });
    expect(failing.supported).toBe(false);
    expect(FakeObserver.instances[0]?.disconnected).toBe(true);
    failing.stop();
    expect(tracker.snapshot()).toEqual({});
  });

  it("swallows errors thrown by malformed observer entry lists", () => {
    FakeObserver.instances = [];
    FakeObserver.mode = "ok";
    const tracker = new PerformanceTracker();
    const ingestSpy = vi.spyOn(tracker, "ingest");
    observePerformance({ PerformanceObserver: FakeObserver as unknown as PerformanceObserverCtor }, tracker);
    const observer = FakeObserver.instances[0]!;
    expect(() =>
      observer.callback(
        {
          getEntries: () => {
            throw new Error("bad entries");
          },
        },
        observer,
      ),
    ).not.toThrow();
    expect(ingestSpy).not.toHaveBeenCalled();
  });
});
