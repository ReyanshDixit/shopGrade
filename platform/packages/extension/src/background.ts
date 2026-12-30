import { auditHtml } from "@shopgrade/core";
import { getBrowserApi, messageFromError } from "./browser";
import {
  MSG_COLLECT,
  isCollectResponse,
  isRunAuditRequest,
  type ErrorResponse,
  type RunAuditResponse,
  type SnapshotReadResponse,
} from "./messages";
import { ensureStorage, saveAudit } from "./storage";

const UNSUPPORTED_MESSAGE =
  "ShopGrade cannot read this page. Open a storefront over http:// or https://, wait for it to load, then try again.";

function failure<Code extends string>(code: Code, message: string): ErrorResponse<Code> {
  return { ok: false, code, message };
}

async function readTabSnapshot(tabId: number): Promise<SnapshotReadResponse> {
  const api = getBrowserApi();
  let first: unknown = null;
  try {
    first = await api.tabs.sendMessage(tabId, { type: MSG_COLLECT });
  } catch {
    first = null;
  }
  if (isCollectResponse(first)) return first;

  try {
    await api.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  } catch {
    return failure("UNSUPPORTED_PAGE", UNSUPPORTED_MESSAGE);
  }

  let second: unknown = null;
  try {
    second = await api.tabs.sendMessage(tabId, { type: MSG_COLLECT });
  } catch {
    second = null;
  }
  if (isCollectResponse(second)) return second;
  return failure("UNSUPPORTED_PAGE", UNSUPPORTED_MESSAGE);
}

export async function runAuditForTab(tabId: number): Promise<RunAuditResponse> {
  const startedAt = Date.now();
  try {
    const collected = await readTabSnapshot(tabId);
    if (!collected.ok) return collected;
    const api = getBrowserApi();
    const report = auditHtml(collected.html, {
      url: collected.url,
      probe: collected.probe,
      mode: "extension",
      now: startedAt,
    });
    const finishedAt = Date.now();
    const summary = await saveAudit(
      api.storage.local,
      { ...report, durationMs: Math.max(0, finishedAt - startedAt) },
      {
        domMutationBatches: collected.mutations.batches,
        savedAt: new Date(finishedAt).toISOString(),
      },
    );
    return { ok: true, summary };
  } catch (error) {
    return failure("AUDIT_FAILED", messageFromError(error, "The audit could not be completed. Try reloading the storefront."));
  }
}

function registerListeners(): void {
  const api = getBrowserApi();
  void ensureStorage(api.storage.local).catch(() => undefined);
  api.runtime.onInstalled?.addListener(() => {
    void ensureStorage(api.storage.local).catch(() => undefined);
  });
  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isRunAuditRequest(message)) return undefined;
    void runAuditForTab(message.tabId).then(sendResponse);
    return true;
  });
}

try {
  registerListeners();
} catch {
  // Loaded outside an extension context.
}

export { MSG_COLLECT };
