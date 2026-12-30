export interface NodeLike {
  nodeType?: number;
  nodeName?: string;
  tagName?: string;
  id?: string;
  className?: string;
  src?: string;
  textContent?: string | null;
  attributes?: Record<string, string> | ArrayLike<{ name: string; value: string }>;
  parentNode?: NodeLike | null;
}

export interface MutationRecordLike {
  type?: string;
  target?: NodeLike | null;
  addedNodes?: ArrayLike<NodeLike>;
  removedNodes?: ArrayLike<NodeLike>;
  attributeName?: string | null;
  oldValue?: string | null;
}

export interface MutationObserverLike {
  observe(target: unknown, options: MutationObserverInit): void;
  disconnect(): void;
  takeRecords?(): MutationRecordLike[];
}

export type MutationObserverCtor = new (
  callback: (records: MutationRecordLike[], observer: MutationObserverLike) => void,
) => MutationObserverLike;

export interface MutationObserverEnv {
  MutationObserver?: MutationObserverCtor;
}

export interface MutationSummary {
  totalRecords: number;
  batches: number;
  addedNodes: number;
  removedNodes: number;
  attributeChanges: number;
  characterDataChanges: number;
  injectedScripts: string[];
  injectedIframes: string[];
  inlineHandlerMutations: number;
  cartMutations: number;
  lastMutationAt: number | null;
}

function nodeNameOf(node: NodeLike): string {
  return (node.tagName ?? node.nodeName ?? "").toUpperCase();
}

function attrOf(node: NodeLike, name: string): string | null {
  if (node.attributes === undefined || node.attributes === null) {
    if (name === "src" && typeof node.src === "string") return node.src;
    if (name === "id" && typeof node.id === "string") return node.id;
    if (name === "class" && typeof node.className === "string") return node.className;
    return null;
  }
  const attrs = node.attributes;
  if (Array.isArray(attrs) || (typeof (attrs as ArrayLike<{ name: string; value: string }>).length === "number" && typeof (attrs as Record<string, string>)[name] !== "string")) {
    const list = attrs as ArrayLike<{ name: string; value: string }>;
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index];
      if (item && item.name === name) return item.value;
    }
    return null;
  }
  const record = attrs as Record<string, string>;
  return typeof record[name] === "string" ? record[name] : null;
}

function identityOf(node: NodeLike | null | undefined): string {
  if (!node) return "";
  const id = typeof node.id === "string" ? node.id : attrOf(node, "id") ?? "";
  const className = typeof node.className === "string" ? node.className : attrOf(node, "class") ?? "";
  return `${id} ${className}`.toLowerCase();
}

function isCartRelated(target: NodeLike | null | undefined): boolean {
  if (!target) return false;
  const identity = `${identityOf(target)} ${identityOf(target.parentNode)}`;
  return /(cart|basket|checkout)/i.test(identity);
}

function collectNodes(list: ArrayLike<NodeLike> | undefined): NodeLike[] {
  const nodes: NodeLike[] = [];
  if (!list) return nodes;
  for (let index = 0; index < list.length; index += 1) {
    const node = list[index];
    if (node) nodes.push(node);
  }
  return nodes;
}

/**
 * Pure DOM mutation state machine. Browser MutationRecords are fed into
 * ingest(); no MutationObserver or DOM global is referenced. This makes
 * mutation-driven audit signals (late-injected trackers, cart drawer updates,
 * inline handler injection) unit-testable in Node and reusable in workers.
 */
export class DomMutationTracker {
  private summary: MutationSummary = {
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
  };
  private readonly maxInjected = 25;

  ingest(records: readonly MutationRecordLike[], timestamp: number | null = null): void {
    if (records.length === 0) return;
    this.summary.batches += 1;
    this.summary.lastMutationAt = timestamp ?? this.summary.lastMutationAt;
    for (const record of records) {
      this.summary.totalRecords += 1;
      const type = record.type ?? "childList";
      if (type === "childList") {
        for (const node of collectNodes(record.addedNodes)) {
          this.summary.addedNodes += 1;
          const name = nodeNameOf(node);
          if (name === "SCRIPT") {
            const src = attrOf(node, "src");
            const text = typeof node.textContent === "string" ? node.textContent : "";
            const label = src ? `script:${src}` : `script:inline(${Math.min(text.length, 99999)})`;
            this.pushInjected(this.summary.injectedScripts, label);
          } else if (name === "IFRAME") {
            const src = attrOf(node, "src") ?? "(no src)";
            this.pushInjected(this.summary.injectedIframes, src);
          }
          if (isCartRelated(node)) this.summary.cartMutations += 1;
        }
        for (const node of collectNodes(record.removedNodes)) {
          this.summary.removedNodes += 1;
          if (isCartRelated(node)) this.summary.cartMutations += 1;
        }
        if (isCartRelated(record.target)) this.summary.cartMutations += 1;
      } else if (type === "attributes") {
        this.summary.attributeChanges += 1;
        const attributeName = (record.attributeName ?? "").toLowerCase();
        if (attributeName.startsWith("on")) {
          this.summary.inlineHandlerMutations += 1;
          const name = nodeNameOf(record.target ?? {}) || "node";
          this.pushInjected(this.summary.injectedScripts, `inline-handler:${name}[${attributeName}]`);
        }
        if (isCartRelated(record.target)) this.summary.cartMutations += 1;
      } else if (type === "characterData") {
        this.summary.characterDataChanges += 1;
        if (isCartRelated(record.target) || isCartRelated(record.target?.parentNode)) {
          this.summary.cartMutations += 1;
        }
      }
    }
  }

  private pushInjected(target: string[], value: string): void {
    if (target.length < this.maxInjected) target.push(value);
  }

  snapshot(): MutationSummary {
    return {
      ...this.summary,
      injectedScripts: [...this.summary.injectedScripts],
      injectedIframes: [...this.summary.injectedIframes],
    };
  }

  reset(): void {
    this.summary = {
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
    };
  }
}

export interface MutationObservation {
  supported: boolean;
  flush(): void;
  stop(): void;
}

/**
 * Attaches a DomMutationTracker using an injected MutationObserver
 * constructor. Pass window.MutationObserver from the content script; in Node
 * tests pass a fake constructor.
 */
export function observeDomMutations(
  env: MutationObserverEnv,
  target: unknown,
  tracker: DomMutationTracker,
  options: MutationObserverInit = {},
  now: () => number = () => Date.now(),
): MutationObservation {
  const Observer = env.MutationObserver;
  if (!Observer || !target) {
    return { supported: false, flush: () => undefined, stop: () => undefined };
  }
  let observer: MutationObserverLike | null = null;
  try {
    observer = new Observer((records) => {
      tracker.ingest(records, now());
    });
    observer.observe(target, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
      ...options,
    });
  } catch {
    try {
      observer?.disconnect();
    } catch {
      // ignore
    }
    return { supported: false, flush: () => undefined, stop: () => undefined };
  }
  return {
    supported: true,
    flush: () => {
      try {
        const pending = observer?.takeRecords?.() ?? [];
        if (pending.length > 0) tracker.ingest(pending, now());
      } catch {
        // ignore
      }
    },
    stop: () => {
      try {
        observer?.disconnect();
      } catch {
        // ignore
      }
    },
  };
}
