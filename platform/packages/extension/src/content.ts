import {
  DomMutationTracker,
  PerformanceTracker,
  observeDomMutations,
  observePerformance,
  type MutationObservation,
  type MutationObserverEnv,
  type PerformanceObserverEnv,
} from "@shopgrade/core";
import { getBrowserApi, messageFromError } from "./browser";
import {
  MAX_COLLECTED_HTML_BYTES,
  MSG_COLLECT,
  isCollectRequest,
  type CollectResponse,
  type CollectedSnapshot,
  type ErrorResponse,
} from "./messages";

function installCollector(): void {
  const host = globalThis as typeof globalThis & { __shopgradeCollectorInstalled?: boolean; window?: Window };
  if (host.__shopgradeCollectorInstalled) return;
  host.__shopgradeCollectorInstalled = true;

  const pageWindow = window;
  const performanceTracker = new PerformanceTracker({ siteHost: location.hostname });
  observePerformance(pageWindow as unknown as PerformanceObserverEnv, performanceTracker, { buffered: true });

  const mutationTracker = new DomMutationTracker();
  const mutationEnv = pageWindow as unknown as MutationObserverEnv;
  let mutationObservation: MutationObservation = observeDomMutations(
    mutationEnv,
    document.documentElement ?? document,
    mutationTracker,
    {},
    () => Date.now(),
  );
  if (!mutationObservation.supported) {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        if (!mutationObservation.supported) {
          mutationObservation = observeDomMutations(mutationEnv, document.documentElement ?? document, mutationTracker, {}, () => Date.now());
        }
      },
      { once: true },
    );
  }

  const collect = (): CollectResponse => {
    try {
      mutationObservation.flush();
      const root = document.documentElement;
      if (!root) {
        const error: ErrorResponse<"NO_DOCUMENT"> = {
          ok: false,
          code: "NO_DOCUMENT",
          message: "This page has no HTML document to audit yet. Wait for it to load and try again.",
        };
        return error;
      }
      const html = root.outerHTML;
      if (html.length === 0) {
        const error: ErrorResponse<"NO_DOCUMENT"> = {
          ok: false,
          code: "NO_DOCUMENT",
          message: "The page HTML is empty, so there is nothing to audit.",
        };
        return error;
      }
      if (new TextEncoder().encode(html).length > MAX_COLLECTED_HTML_BYTES) {
        const error: ErrorResponse<"PAGE_TOO_LARGE"> = {
          ok: false,
          code: "PAGE_TOO_LARGE",
          message: "This page's HTML is larger than the 5 MB collector limit. Save a smaller HTML snapshot or audit it with the CLI.",
        };
        return error;
      }
      const snapshot: CollectedSnapshot = {
        ok: true,
        html,
        url: location.href,
        title: document.title,
        probe: performanceTracker.snapshot(),
        mutations: mutationTracker.snapshot(),
        collectedAt: new Date().toISOString(),
      };
      return snapshot;
    } catch (error) {
      const failure: ErrorResponse<"COLLECT_FAILED"> = {
        ok: false,
        code: "COLLECT_FAILED",
        message: messageFromError(error, "ShopGrade could not collect this page."),
      };
      return failure;
    }
  };

  try {
    const api = getBrowserApi();
    api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isCollectRequest(message)) return undefined;
      sendResponse(collect());
      return true;
    });
  } catch {
    // Extension APIs are unavailable when the bundle is evaluated outside an extension.
  }
}

installCollector();

export { MSG_COLLECT };
