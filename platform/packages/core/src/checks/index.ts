import type { AuditCheckResult } from "../types";
import type { CheckContext } from "./helpers";
import { runPerformanceChecks } from "./performance";
import { runSeoChecks } from "./seo";
import { runShopifyChecks } from "./shopify";
import { runTrustChecks } from "./trust";

export * from "./helpers";
export { runPerformanceChecks } from "./performance";
export { runSeoChecks } from "./seo";
export { runShopifyChecks } from "./shopify";
export { runTrustChecks } from "./trust";

export function runAllChecks(context: CheckContext): AuditCheckResult[] {
  return [
    ...runPerformanceChecks(context),
    ...runSeoChecks(context),
    ...runShopifyChecks(context),
    ...runTrustChecks(context),
  ];
}
