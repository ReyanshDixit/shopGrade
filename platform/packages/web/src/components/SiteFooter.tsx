import type { ReactNode } from "react";
import { Logo } from "@shopgrade/ui";
import { navigate } from "../lib/router";

export function SiteFooter(): ReactNode {
  return (
    <footer className="web-footer">
      <div className="web-footer__inner">
        <div className="web-footer__brand">
          <Logo />
          <p>
            Privacy-first Shopify storefront audits. Scores are based on the captured page at audit time and are not a guarantee of
            rankings, revenue or compliance.
          </p>
        </div>
        <div className="web-footer__cols">
          <div className="web-footer__col">
            <span className="web-footer__heading">Product</span>
            <a href="/app">Audit workspace</a>
            <a href="/app?sample=1">Sample storefront</a>
            <a href="/compare">Compare audits</a>
            <button type="button" className="web-link-button" onClick={() => navigate("/")}>
              Pricing on home
            </button>
          </div>
          <div className="web-footer__col">
            <span className="web-footer__heading">Trust</span>
            <a href="/privacy">Privacy policy</a>
            <a href="/terms">Terms of service</a>
            <a href="/app?panel=workspace">Workspace &amp; billing</a>
          </div>
          <div className="web-footer__col">
            <span className="web-footer__heading">Build</span>
            <span>CLI: npx shopgrade audit &lt;url&gt;</span>
            <span>Chrome + Firefox MV3 extension</span>
            <span>Self-hosted Fastify + Postgres</span>
          </div>
        </div>
      </div>
      <div className="web-footer__base">
        <span>© 2026 ShopGrade. Independent tool, not affiliated with Shopify Inc.</span>
        <span>No ad trackers. No shopper PII. Local-first by default.</span>
      </div>
    </footer>
  );
}
