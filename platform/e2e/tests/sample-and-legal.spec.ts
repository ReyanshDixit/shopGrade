import { expect, test } from "@playwright/test";
import { waitForReportPage } from "../fixtures/helpers";

test("landing page, consent persistence, sample audit and legal pages work without a backend", async ({ page }) => {
  await page.goto("/?nosw=1");

  await expect(
    page.getByRole("heading", { name: /Know exactly what is slowing your Shopify storefront down/ }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Built for merchants, developers and agencies." })).toBeVisible();

  const banner = page.getByRole("dialog", { name: "Your storefront data stays yours" });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Reject non-essential" }).click();
  await expect(banner).toBeHidden();
  const consent = await page.evaluate(() => window.localStorage.getItem("shopgrade:consent:v1"));
  expect(consent).toBeTruthy();
  expect(JSON.parse(consent as string)).toMatchObject({ analytics: false, version: 1 });

  await page.reload();
  await expect(page.getByRole("dialog", { name: "Your storefront data stays yours" })).toHaveCount(0);

  await page.getByRole("link", { name: "Open audit app" }).click();
  await expect(page.getByRole("heading", { name: "Audit a storefront" })).toBeVisible();
  await expect(page.getByText("Local-only mode", { exact: true }).first()).toBeVisible();

  await page.getByRole("tab", { name: /Sample storefront/ }).click();
  await expect(page.getByText("Bundled sample: Northwind Goods")).toBeVisible();
  await page.getByRole("button", { name: /Run sample audit/ }).click();

  await waitForReportPage(page);
  await expect(page.getByRole("heading", { name: "northwind.example", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: "Overall score: 100 out of 100" })).toBeVisible();
  await expect(page.getByText("Grade A", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("28 passed", { exact: true }).first()).toBeVisible();
  const reportText = await page.locator("body").innerText();
  expect(reportText).toContain("28 passed");
  expect(reportText).toContain("0 skipped");
  expect(reportText).toContain("100% evidence confidence");

  await page.goto("/?nosw=1#/privacy");
  await expect(page.getByRole("heading", { name: "Privacy policy", level: 1 })).toBeVisible();
  await expect(page.getByText("2. Data that stays on your device")).toBeVisible();
  await page.getByRole("link", { name: "Read terms of service" }).click();
  await expect(page.getByRole("heading", { name: "Terms of service", level: 1 })).toBeVisible();
  await expect(page.getByText("3. Acceptable use")).toBeVisible();
});
