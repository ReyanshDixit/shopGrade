import { describe, expect, it } from "vitest";
import {
  DomMutationTracker,
  observeDomMutations,
  type MutationObserverCtor,
  type MutationObserverLike,
  type MutationRecordLike,
  type NodeLike,
} from "../src/index";

function nodes(...items: NodeLike[]): ArrayLike<NodeLike> {
  return items;
}

describe("DomMutationTracker", () => {
  it("ignores empty batches", () => {
    const tracker = new DomMutationTracker();
    tracker.ingest([], 1000);
    expect(tracker.snapshot()).toEqual({
      totalRecords: 0,
      batches: 0,
      addedNodes: 0,
      removedNodes: 0,
      attributeChanges: 0,
      characterDataChanges: 0,
      injectedScripts: [],
      injectedIframes: [],
      inlineHandlerMutations: 0,
      cartMutations: 0,
      lastMutationAt: null,
    });
  });

  it("records injected scripts, iframes, removals and timestamps", () => {
    const tracker = new DomMutationTracker();
    tracker.ingest(
      [
        {
          type: "childList",
          target: { id: "main" },
          addedNodes: nodes(
            { tagName: "SCRIPT", attributes: { src: "https://connect.facebook.net/en_US/fbevents.js" } },
            { tagName: "SCRIPT", textContent: "console.log('late pixel')" },
            { tagName: "IFRAME", attributes: { src: "https://www.googletagmanager.com/ns.html?id=GTM-TEST" } },
            { tagName: "DIV" },
          ),
          removedNodes: nodes({ tagName: "P" }, { tagName: "SPAN" }),
        },
      ],
      1234,
    );
    const summary = tracker.snapshot();
    expect(summary.batches).toBe(1);
    expect(summary.totalRecords).toBe(1);
    expect(summary.addedNodes).toBe(4);
    expect(summary.removedNodes).toBe(2);
    expect(summary.injectedScripts).toEqual([
      "script:https://connect.facebook.net/en_US/fbevents.js",
      "script:inline(25)",
    ]);
    expect(summary.injectedIframes).toEqual(["https://www.googletagmanager.com/ns.html?id=GTM-TEST"]);
    expect(summary.lastMutationAt).toBe(1234);
  });

  it("detects inline event handler mutations as injected scripts", () => {
    const tracker = new DomMutationTracker();
    tracker.ingest([
      { type: "attributes", target: { tagName: "IMG" }, attributeName: "onerror" },
      { type: "attributes", target: { tagName: "A" }, attributeName: "href" },
    ]);
    const summary = tracker.snapshot();
    expect(summary.attributeChanges).toBe(2);
    expect(summary.inlineHandlerMutations).toBe(1);
    expect(summary.injectedScripts).toEqual(["inline-handler:IMG[onerror]"]);
  });

  it("counts cart-related mutations from classes, ids, parents and text changes", () => {
    const tracker = new DomMutationTracker();
    tracker.ingest([
      { type: "childList", target: { className: "cart-drawer__body" }, addedNodes: nodes({ id: "cart-item-1" }) },
      { type: "attributes", target: { id: "CartCount" }, attributeName: "class" },
      { type: "characterData", target: { parentNode: { className: "mini-cart__count" } } },
      { type: "characterData", target: { parentNode: { className: "product-card" } } },
    ]);
    expect(tracker.snapshot().cartMutations).toBe(4);
    expect(tracker.snapshot().characterDataChanges).toBe(2);
  });

  it("supports NamedNodeMap-like attribute lists and caps injected script entries", () => {
    const tracker = new DomMutationTracker();
    const attributes = { length: 1, 0: { name: "src", value: "https://cdn.example/a.js" } };
    const addedNodes = Array.from({ length: 40 }, (_, index) => ({
      tagName: "SCRIPT",
      attributes: index === 0 ? attributes : { src: `https://cdn.example/${index}.js` },
    }));
    tracker.ingest([{ type: "childList", addedNodes }]);
    const summary = tracker.snapshot();
    expect(summary.injectedScripts).toHaveLength(25);
    expect(summary.injectedScripts[0]).toBe("script:https://cdn.example/a.js");
    expect(summary.addedNodes).toBe(40);
  });

  it("returns defensive copies and resets cleanly", () => {
    const tracker = new DomMutationTracker();
    tracker.ingest([{ type: "childList", addedNodes: nodes({ tagName: "SCRIPT", attributes: { src: "https://a.example/x.js" } }) }], 50);
    const snapshot = tracker.snapshot();
    snapshot.injectedScripts.push("mutated");
    expect(tracker.snapshot().injectedScripts).toEqual(["script:https://a.example/x.js"]);
    tracker.reset();
    expect(tracker.snapshot().totalRecords).toBe(0);
    expect(tracker.snapshot().injectedScripts).toEqual([]);
  });
});

class FakeMutationObserver implements MutationObserverLike {
  static instances: FakeMutationObserver[] = [];
  static throwOnObserve = false;
  callback: (records: MutationRecordLike[], observer: MutationObserverLike) => void;
  observed: { target: unknown; options: MutationObserverInit } | null = null;
  disconnected = false;
  pending: MutationRecordLike[] = [];

  constructor(callback: (records: MutationRecordLike[], observer: MutationObserverLike) => void) {
    this.callback = callback;
    FakeMutationObserver.instances.push(this);
  }

  observe(target: unknown, options: MutationObserverInit): void {
    if (FakeMutationObserver.throwOnObserve) throw new Error("cannot observe");
    this.observed = { target, options };
  }

  disconnect(): void {
    this.disconnected = true;
  }

  takeRecords(): MutationRecordLike[] {
    const records = this.pending;
    this.pending = [];
    return records;
  }

  emit(records: MutationRecordLike[]): void {
    this.callback(records, this);
  }
}

describe("observeDomMutations", () => {
  it("observes with sensible defaults and ingests callback + pending records", () => {
    FakeMutationObserver.instances = [];
    FakeMutationObserver.throwOnObserve = false;
    const tracker = new DomMutationTracker();
    const target = { id: "document-root" };
    const observation = observeDomMutations(
      { MutationObserver: FakeMutationObserver as unknown as MutationObserverCtor },
      target,
      tracker,
      { attributeFilter: ["src"] },
      () => 777,
    );
    expect(observation.supported).toBe(true);
    const observer = FakeMutationObserver.instances[0]!;
    expect(observer.observed?.target).toBe(target);
    expect(observer.observed?.options).toEqual({
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
      attributeFilter: ["src"],
    });
    observer.emit([{ type: "childList", addedNodes: nodes({ tagName: "SCRIPT", attributes: { src: "https://late.example/x.js" } }) }]);
    expect(tracker.snapshot().injectedScripts).toEqual(["script:https://late.example/x.js"]);
    expect(tracker.snapshot().lastMutationAt).toBe(777);
    observer.pending = [{ type: "attributes", target: { tagName: "IMG" }, attributeName: "onload" }];
    observation.flush();
    expect(tracker.snapshot().inlineHandlerMutations).toBe(1);
    observation.flush();
    expect(tracker.snapshot().totalRecords).toBe(2);
    observation.stop();
    expect(observer.disconnected).toBe(true);
  });

  it("is a safe no-op without MutationObserver or target", () => {
    const tracker = new DomMutationTracker();
    const a = observeDomMutations({}, {}, tracker);
    expect(a.supported).toBe(false);
    a.flush();
    a.stop();
    const b = observeDomMutations(
      { MutationObserver: FakeMutationObserver as unknown as MutationObserverCtor },
      null,
      tracker,
    );
    expect(b.supported).toBe(false);

    FakeMutationObserver.instances = [];
    FakeMutationObserver.throwOnObserve = true;
    const c = observeDomMutations(
      { MutationObserver: FakeMutationObserver as unknown as MutationObserverCtor },
      {},
      tracker,
    );
    expect(c.supported).toBe(false);
    expect(FakeMutationObserver.instances[0]?.disconnected).toBe(true);
  });
});
