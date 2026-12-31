import { expect, test } from "@playwright/test";
import { seedAcceptedConsent, waitForReportPage } from "../fixtures/helpers";
import { WEAK_SNAPSHOT_HTML } from "../fixtures/reports";

test("compare page diffs two local audits, survives reload and respects swaps", async ({ context, page }) => {
  await seedAcceptedConsent(context);

  // First audit: the bundled sample storefront scores 100.
  await page.goto("/app?nosw=1");
  await page.getByRole("tab", { name: /Sample storefront/ }).click();
  await page.getByRole("button", { name: /Run sample audit/ }).click();
  await waitForReportPage(page);
  await expect(page.getByRole("img", { name: "Overall score: 100 out of 100" })).toBeVisible();

  // Second audit: a weak HTML snapshot scores 54.
  await page.goto("/app?nosw=1");
  await page.getByRole("tab", { name: /HTML snapshot/ }).click();
  await page.getByLabel("Page HTML").fill(WEAK_SNAPSHOT_HTML);
  await page.getByRole("button", { name: /Audit snapshot/ }).click();
  await waitForReportPage(page);
  await expect(page.getByRole("img", { name: "Overall score: 54 out of 100" })).toBeVisible();

  await page.goto("/app?nosw=1");
  await page.getByRole("link", { name: "Compare two" }).click();
  await expect(page).toHaveURL(/\/compare\?before=aud_[^&]+&after=aud_/);
  await expect(page.getByRole("heading", { name: "See what changed between two audits" })).toBeVisible();

  // Defaults: older sample report as baseline, newer weak snapshot as after.
  await expect(page.getByText("-46 overall · Regressed")).toBeVisible();
  await expect(page.getByText("23 regressed", { exact: true })).toBeVisible();
  await expect(page.getByText("17 unchanged", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Improved checks (0)" })).toBeVisible();

  await page.getByRole("button", { name: "Swap before / after" }).click();
  await expect(page.getByText("+46 overall · Improved")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Improved checks (23)" })).toBeVisible();
  await expect(page.locator(".web-compare-unchanged summary")).toHaveText("Unchanged checks (17)");
  await expect(page).toHaveURL(/\/compare\?before=aud_[^&]+&after=aud_/);

  // Reload on the clean URL must keep the comparison (SPA fallback and absolute asset base).
  await page.reload();
  await expect(page.getByText("+46 overall · Improved")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Improved checks \(\d+\)/ })).toBeVisible();
  await expect(page.locator(".web-compare-checks .web-compare-check").first()).toBeVisible();

  // Opening the after report from the comparison navigates to its report page.
  await page.getByRole("link", { name: "Open after report" }).click();
  await waitForReportPage(page);
  await expect(page.getByRole("link", { name: "Back to app" })).toBeVisible();

  // Legacy hash bookmarks are rewritten to clean paths.
  await page.goto("/?nosw=1#/app");
  await expect(page.getByRole("heading", { name: "Audit a storefront" })).toBeVisible();
  await expect(page).toHaveURL(/\/app\?nosw=1$/);
});
