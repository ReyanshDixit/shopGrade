import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seedAcceptedConsent, waitForReportPage } from "../fixtures/helpers";
import { WEAK_SNAPSHOT_HTML, WEAK_SNAPSHOT_MARKER } from "../fixtures/reports";

test("HTML snapshot mode scores a weak page, exports redacted JSON and manages local history", async ({ context, page }) => {
  await seedAcceptedConsent(context);

  await page.goto("/?nosw=1#/app");
  await expect(page.getByText("Local-only mode", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Connect a backend to audit URLs")).toBeVisible();

  await page.getByRole("tab", { name: /HTML snapshot/ }).click();
  await page.getByLabel("Page HTML").fill(WEAK_SNAPSHOT_HTML);
  await page.getByRole("button", { name: /Audit snapshot/ }).click();

  await waitForReportPage(page);
  await expect(page.getByRole("heading", { name: "HTML snapshot", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: "Overall score: 53 out of 100" })).toBeVisible();
  await expect(page.getByText("Grade D", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Overall 53\/100 with 73% evidence confidence/)).toBeVisible();
  await expect(page.getByText("Local-first report", { exact: true })).toBeVisible();
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).toContain("7 skipped");
  expect(bodyText).toContain("Search indexability");
  await expect(page.getByText("Local-only mode", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect a backend" })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^shopgrade-.*\.json$/);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  const exported = JSON.parse(await readFile(downloadPath as string, "utf8")) as {
    id: string;
    mode: string;
    url: string | null;
    score: { overall: number; grade: string; confidence: number };
    summary: { skipped: number; failed: number };
    checks: Array<{ id: string; status: string }>;
  };
  expect(exported.mode).toBe("web");
  expect(exported.url).toBeNull();
  expect(exported.score.overall).toBe(53);
  expect(exported.score.grade).toBe("D");
  expect(exported.score.confidence).toBeCloseTo(0.731, 3);
  expect(exported.summary.skipped).toBe(7);
  expect(exported.checks.find((check) => check.id === "seo.title")?.status).toBe("fail");
  expect(JSON.stringify(exported)).not.toContain(WEAK_SNAPSHOT_MARKER);
  expect(JSON.stringify(exported)).not.toContain("<!doctype");
  expect(JSON.stringify(exported)).not.toContain("shopify-section-hero");
  expect(exported).not.toHaveProperty("html");

  await page.getByRole("link", { name: "Back to app" }).click();
  await expect(page.getByRole("heading", { name: "Audit a storefront" })).toBeVisible();
  const historyItem = page.locator(".web-history__item").first();
  await expect(historyItem).toContainText("HTML snapshot");
  await expect(historyItem).toContainText("53");

  page.once("dialog", (dialog) => void dialog.accept());
  await historyItem.getByRole("button", { name: /Delete local report/ }).click();
  await expect(page.getByText("No local audits yet")).toBeVisible();
  await expect(page.locator(".web-history__item")).toHaveCount(0);
});
