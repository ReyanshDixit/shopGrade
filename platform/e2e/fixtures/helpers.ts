import type { BrowserContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { CONSENT_ACCEPTED } from "./reports";

export async function seedAcceptedConsent(context: BrowserContext): Promise<void> {
  await context.addInitScript((value) => {
    try {
      if (!window.localStorage.getItem("shopgrade:consent:v1")) {
        window.localStorage.setItem("shopgrade:consent:v1", value);
      }
    } catch {
      // The app still works when storage is blocked; tests run with storage available.
    }
  }, CONSENT_ACCEPTED);
}

export async function waitForReportPage(page: Page): Promise<string> {
  await page.waitForURL(/#\/report\/aud_[A-Za-z0-9_-]+/);
  const hash = new URL(page.url()).hash;
  const match = hash.match(/#\/report\/([^?]+)/);
  if (!match) throw new Error(`Could not extract report id from ${page.url()}`);
  return decodeURIComponent(match[1]);
}

export async function readWorkspaceId(page: Page): Promise<string> {
  const workspaceId = await page.evaluate(() => window.localStorage.getItem("shopgrade:workspace:v1"));
  expect(workspaceId, "workspace id should exist in localStorage").toMatch(/^ws_[A-Za-z0-9]+$/);
  return workspaceId as string;
}
