import type { ReactNode } from "react";
import { buttonClassName, Logo } from "@shopgrade/ui";
import { SiteFooter } from "../components/SiteFooter";

const EFFECTIVE_DATE = "29 December 2026";

interface Section {
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const PRIVACY_SECTIONS: Section[] = [
  {
    title: "1. Who this policy covers",
    paragraphs: [
      "This policy explains how the ShopGrade web app, browser extension, CLI and self-hosted backend handle data. ShopGrade is an independent storefront auditing tool and is not affiliated with Shopify Inc. If you use a ShopGrade instance operated by someone else, that operator is responsible for the backend data described below.",
    ],
  },
  {
    title: "2. Data that stays on your device",
    paragraphs: [
      "The extension and web app run the audit engine locally. The following stays in your browser unless you explicitly send it somewhere:",
    ],
    bullets: [
      "The HTML of the page you audit, including any text a storefront renders. It is processed in memory and is not written into saved reports.",
      "Saved reports in the web app (IndexedDB) or extension (browser storage). Reports contain scores, check results, evidence summaries and URLs with query strings and fragments removed.",
      "Settings such as your backend URL, workspace ID, consent choice, author name for annotations and AI endpoint configuration. AI API keys are kept in session storage for the current tab only.",
      "In the extension, an optional local history of up to 50 audits. Legacy v1 data is migrated in place and the original keys are preserved.",
    ],
  },
  {
    title: "3. Data sent to a workspace backend",
    paragraphs: [
      "If you configure a backend URL and keep workspace sync enabled, the web app and CLI can send data to that backend. The backend stores workspace records, report JSON (never raw HTML), annotations and share links in Postgres or, in development, in memory.",
      "Report JSON includes the redacted page URL (scheme, host and path only), scores, Shopify detection signals, check evidence and any AI review you attach. Share links are public to anyone who has the token until they expire or are rotated. Annotations are visible to workspace users and are not returned by the public share endpoint.",
      "The backend logs operational metadata such as routes, status codes and timing. It is designed not to log authorization headers, cookies or workspace headers. Self-hosting operators control their own logging and retention.",
    ],
  },
  {
    title: "4. URL proxy",
    paragraphs: [
      "When you ask the backend to fetch a storefront URL, the backend contacts that URL on your behalf. It rejects non-http(s) schemes, embedded credentials, private or loopback addresses, blocked hostnames and non-standard ports unless the operator explicitly enables private proxying for local development. The fetched HTML is returned to your browser for local auditing and is not persisted by the proxy.",
    ],
  },
  {
    title: "5. AI-assisted review",
    paragraphs: [
      "AI review is off by default and requires a checked consent box for each report. The payload builder sends only non-PII audit findings: scores, grades, category summaries, detected app and tracker names, truncated check summaries and evidence, and a redacted URL. It does not send raw HTML, page copy, shopper data, form values or images.",
      "You choose the endpoint. A local Ollama instance keeps the request on your machine. An OpenAI-compatible endpoint receives the payload under that provider's terms. The API key you enter stays in session storage for the current tab and is not written into reports or synced to the workspace. The backend may also be configured by its operator with an AI endpoint; in that case the same non-PII payload is sent only when the caller requests an AI review with consent.",
    ],
  },
  {
    title: "6. Optional anonymous analytics",
    paragraphs: [
      "The consent banner lets you opt in to anonymous, aggregated product events. If you accept and a backend is configured, the web app may send an allow-listed event name (for example audit_completed) with only coarse labels such as mode, grade band or AI provider. The backend increments an OpenTelemetry counter; it does not store URLs, page content, workspace IDs, IP-based profiles or other identifiers. Rejecting analytics disables these requests.",
      "The backend also emits operational OpenTelemetry traces, metrics and logs when its operator configures an OTLP endpoint. Those are infrastructure telemetry controlled by the operator, not advertising trackers.",
    ],
  },
  {
    title: "7. Cookies and browser storage",
    paragraphs: [
      "ShopGrade does not use advertising cookies or cross-site tracking pixels. It uses browser storage that is necessary for the product to work: localStorage for settings and consent, IndexedDB for local reports, sessionStorage for transient notices and AI keys, and extension storage for saved extension audits. The service worker caches app-shell assets so the PWA can open offline; it does not cache API responses.",
    ],
  },
  {
    title: "8. Extension permissions",
    paragraphs: [
      "The Chrome and Firefox Manifest V3 extensions request storage (local audit history), activeTab (acting on the tab you open the popup on) and scripting (injecting the collector if the content script is not already present). Host permissions for http and https pages are declared so the content script can measure performance and DOM mutations on storefronts. The extension does not read pages until you run an audit.",
    ],
  },
  {
    title: "9. Retention, deletion and your choices",
    paragraphs: [
      "You can delete local reports and clear history at any time in the app or extension. Workspace reports can be deleted by workspace users; share links can be rotated and expire according to the workspace plan (30, 90 or 365 days). Local browser data can be removed by clearing site data or uninstalling the extension.",
      "Because the project does not operate a central account database, requests about data held by a self-hosted backend must go to the operator of that backend. If you run your own instance, you control backups, retention and deletion.",
    ],
  },
  {
    title: "10. Security and changes",
    paragraphs: [
      "ShopGrade uses reasonable technical safeguards, including SSRF protections on the proxy, input validation, redacted URLs and no raw HTML in reports. No internet service is perfectly secure, so do not submit confidential page HTML or credentials.",
      "We may update this policy as the product changes. The effective date above will change when we do, and material changes will be reflected in the repository documentation.",
    ],
  },
];

const TERMS_SECTIONS: Section[] = [
  {
    title: "1. Acceptance",
    paragraphs: [
      "By using the ShopGrade web app, extension, CLI or backend, you agree to these terms. If you use ShopGrade on behalf of an organization, you confirm that you may accept these terms for that organization. If you do not agree, do not use the service.",
    ],
  },
  {
    title: "2. What ShopGrade does",
    paragraphs: [
      "ShopGrade produces automated, heuristic storefront audits for Shopify and Shopify-like storefronts. Scores, grades, findings and AI reviews are informational estimates based on the page captured at audit time. They are not legal, security, accessibility, tax or financial advice, and they are not a guarantee of search rankings, conversion rate, revenue, compliance or uptime.",
    ],
  },
  {
    title: "3. Acceptable use",
    paragraphs: [
      "You may audit only storefronts that you own, operate or are authorized to test. You must not use the URL proxy or CLI to probe internal networks, bypass access controls, overload third-party sites or violate applicable law. The proxy's SSRF protections are a safety baseline, not permission to target systems you do not control.",
      "You must not attempt to disrupt the service, reverse-engineer paid limits, resell access without authorization, or upload malicious HTML or content that exploits the app or backend.",
    ],
  },
  {
    title: "4. Plans, limits and billing",
    paragraphs: [
      "The default limits are: Free, 5 audits and 5 AI reviews per month, 1 seat, 30-day share links; Pro, 100 audits and 100 AI reviews per month, 3 seats, 90-day share links; Agency, 1,000 audits and 500 AI reviews per month, 15 seats, 365-day share links, white-label shared reports. The self-hosted operator may change limits in the source code.",
      "When a real billing provider such as Stripe is enabled, paid plans renew automatically until cancelled and are billed according to the checkout terms shown by that provider. Mock billing exists only for evaluation and creates no payment obligation. Usage counters reset by calendar month in UTC. Exceeding a limit blocks new audits or AI reviews, not access to existing local reports.",
    ],
  },
  {
    title: "5. Third-party services",
    paragraphs: [
      "The app can connect to services you or your operator choose, including your backend, Postgres, Stripe, an AI endpoint such as Ollama or an OpenAI-compatible API, and an OpenTelemetry collector. Those services are governed by their own terms and privacy practices. ShopGrade is not responsible for third-party services.",
    ],
  },
  {
    title: "6. Intellectual property",
    paragraphs: [
      "ShopGrade's source code, name, interface and documentation are the property of their respective authors and are provided under the license included in the project repository (or as otherwise agreed in writing with the repository owner). You retain ownership of the pages and reports you create. You grant the operator of any backend you use permission to store reports as needed to provide workspaces and sharing.",
    ],
  },
  {
    title: "7. Availability and disclaimers",
    paragraphs: [
      "The service is provided on an 'as is' and 'as available' basis without warranties of any kind, whether express or implied, including fitness for a particular purpose, accuracy and non-infringement. Self-hosted deployments are operated by you or your provider, and features such as Postgres persistence, Stripe billing, AI review and OpenTelemetry depend on correct configuration.",
    ],
  },
  {
    title: "8. Limitation of liability",
    paragraphs: [
      "To the maximum extent permitted by law, ShopGrade's authors and contributors are not liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data or goodwill, arising from your use of the service. For paid plans operated by a provider, total liability is limited to the amounts paid for the service in the three months before the claim. Nothing limits liability that cannot lawfully be limited.",
    ],
  },
  {
    title: "9. Suspension and termination",
    paragraphs: [
      "A self-hosted operator may suspend or remove a workspace, share link or deployment for abuse, security risk or non-payment. You may stop using the service at any time and delete local data, workspace reports and share links. Clauses that by their nature should survive termination, including disclaimers and liability limits, will survive.",
    ],
  },
  {
    title: "10. Changes",
    paragraphs: [
      "These terms may be updated as the product evolves. Continued use after an update means you accept the revised terms. The effective date above shows when this version took effect.",
    ],
  },
];

function LegalBody({ sections }: { sections: Section[] }): ReactNode {
  return (
    <div className="web-legal__body">
      {sections.map((section) => (
        <section key={section.title} className="web-legal__section">
          <h2>{section.title}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.bullets ? (
            <ul>
              {section.bullets.map((bullet) => (
                <li key={bullet}>{bullet}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </div>
  );
}

export function LegalPage({ kind }: { kind: "privacy" | "terms" }): ReactNode {
  const isPrivacy = kind === "privacy";
  return (
    <div className="sg-scope web-page">
      <header className="web-nav">
        <div className="web-nav__inner">
          <a href="#/" className="web-nav__brand" aria-label="ShopGrade home">
            <Logo />
          </a>
          <div className="web-nav__actions">
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="#/privacy">
              Privacy
            </a>
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="#/terms">
              Terms
            </a>
            <a className={buttonClassName({ variant: "accent", size: "sm" })} href="#/app">
              Open audit app
            </a>
          </div>
        </div>
      </header>
      <main className="web-legal">
        <div className="web-legal__inner">
          <span className="web-eyebrow">Legal</span>
          <h1>{isPrivacy ? "Privacy policy" : "Terms of service"}</h1>
          <p className="web-legal__intro">
            {isPrivacy
              ? "Plain-language explanation of what stays in your browser, what optionally goes to a workspace backend, and how consent works."
              : "The rules for using ShopGrade, including acceptable use, plan limits, billing and disclaimers."}
          </p>
          <p className="web-legal__meta">
            Effective {EFFECTIVE_DATE} · Also available from the consent banner and footer links at any time.
          </p>
          <LegalBody sections={isPrivacy ? PRIVACY_SECTIONS : TERMS_SECTIONS} />
          <div className="web-legal__foot">
            <a className={buttonClassName({ variant: "secondary", size: "sm" })} href={isPrivacy ? "#/terms" : "#/privacy"}>
              {isPrivacy ? "Read terms of service" : "Read privacy policy"}
            </a>
            <a className={buttonClassName({ variant: "primary", size: "sm" })} href="#/app">
              Back to audit app
            </a>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
