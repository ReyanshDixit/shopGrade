import type { AuditCheckResult } from "../types";
import { runAccessibilityChecks } from "./accessibility";
import { runContentChecks } from "./content";
import type { CheckContext } from "./helpers";
import { runPerformanceChecks } from "./performance";
import { runSeoChecks } from "./seo";
import { runShopifyChecks } from "./shopify";
import { runTrustChecks } from "./trust";

export * from "./helpers";
export { runAccessibilityChecks } from "./accessibility";
export { runContentChecks } from "./content";
export { runPerformanceChecks } from "./performance";
export { runSeoChecks } from "./seo";
export { runShopifyChecks } from "./shopify";
export { runTrustChecks } from "./trust";

export function runAllChecks(context: CheckContext): AuditCheckResult[] {
  return [
    ...runPerformanceChecks(context),
    ...runSeoChecks(context),
    ...runContentChecks(context),
    ...runAccessibilityChecks(context),
    ...runShopifyChecks(context),
    ...runTrustChecks(context),
  ];
}
