import type { ReactNode } from "react";
import {
  Badge,
  Button,
  CategoryBars,
  GradePill,
  IconArrowRight,
  IconCheck,
  IconClock,
  IconGauge,
  IconGlobe,
  IconShield,
  IconSpark,
  Logo,
  ScoreRing,
  buttonClassName,
  cn,
} from "@shopgrade/ui";
import { SAMPLE_REPORT, SAMPLE_STOREFRONT_NAME } from "../lib/sample";
import { navigate, scrollToSection } from "../lib/router";
import { SiteFooter } from "../components/SiteFooter";

const PLANS = [
  {
    id: "free",
    name: "Free",
    price: 0,
    tagline: "For a first look at one storefront.",
    features: ["5 audits per month", "All 40 storefront checks", "Local-first browser history", "30-day share links"],
    cta: "Start free",
    accent: false,
  },
  {
    id: "pro",
    name: "Pro",
    price: 19,
    tagline: "For operators shipping theme and app changes weekly.",
    features: ["100 audits per month", "AI review with explicit consent", "Share links up to 90 days", "Annotations and 3 seats"],
    cta: "Start with Pro",
    accent: true,
  },
  {
    id: "agency",
    name: "Agency",
    price: 79,
    tagline: "For teams auditing a portfolio of stores.",
    features: ["1,000 audits per month", "White-label shared reports", "365-day share links", "15 seats and shared notes"],
    cta: "Start with Agency",
    accent: false,
  },
] as const;

const FEATURES = [
  {
    icon: <IconGauge />,
    title: "Performance that reflects the field",
    body: "The extension observes LCP, CLS, TBT, long tasks, navigation and resource timing on the live page. Snapshot mode skips field checks instead of guessing.",
  },
  {
    icon: <IconGlobe />,
    title: "SEO and structured data",
    body: "Title and meta length, canonical, robots, headings, image alt coverage, Open Graph, Twitter cards, hreflang-safe link checks and JSON-LD Product validity.",
  },
  {
    icon: <IconSpark />,
    title: "Shopify-aware detection",
    body: "Identifies Shopify signals, theme metadata, sections, CDN assets, installed apps and third-party trackers, then flags bloat that slows storefronts.",
  },
  {
    icon: <IconShield />,
    title: "Trust and privacy hygiene",
    body: "HTTPS and mixed content, consent signals, policy links, security headers and tracking pixels are checked with clear evidence for every finding.",
  },
  {
    icon: <IconClock />,
    title: "One engine, four surfaces",
    body: "The same pure TypeScript engine powers the browser extension, web app, CLI and Node scripts. Scores stay consistent across every surface.",
  },
  {
    icon: <IconCheck />,
    title: "Agency-ready workspaces",
    body: "Optional self-hosted backend adds team workspaces, annotations, share links, white-label reports and usage-based plans when you need them.",
  },
];

const STEPS = [
  {
    number: "01",
    title: "Capture",
    body: "Open the extension on a storefront, paste an HTML snapshot, run the CLI, or let your self-hosted backend fetch the page through its SSRF-safe proxy.",
  },
  {
    number: "02",
    title: "Score",
    body: "40 weighted checks across performance, SEO, content, accessibility, Shopify hygiene and trust produce a 0-100 score, grade and evidence confidence. Skipped checks never penalize you.",
  },
  {
    number: "03",
    title: "Fix and share",
    body: "Work down prioritized fixes with concrete evidence, export Markdown or JSON, keep a local history, then optionally sync a workspace for notes and white-label share links.",
  },
];

const FAQS = [
  {
    q: "Does ShopGrade send my storefront HTML anywhere?",
    a: "No. The extension and web app run the audit locally in your browser. HTML snapshots stay on your device. A report is only sent to a backend when you configure a workspace and keep workspace sync on. Reports never contain raw HTML, and URLs are stored without query strings or fragments.",
  },
  {
    q: "What is the difference between sample and live audits?",
    a: "The bundled sample storefront uses a synthetic runtime probe so you can see real field metrics immediately. URL proxy audits fetch the HTML through your backend and score static signals; field metrics stay skipped until you run the extension or CLI with a real browser probe.",
  },
  {
    q: "Is the AI review required?",
    a: "No. It is opt-in per report. The payload includes only scores, non-PII findings and redacted URLs. You can point it at a local Ollama model or an OpenAI-compatible endpoint, and the API key stays in the browser tab.",
  },
  {
    q: "Can I self-host everything?",
    a: "Yes. The backend ships as a Docker image with Postgres support, and the web app is a static PWA. Free-tier limits are configurable in code, billing can run in mock mode for evaluation or Stripe for live subscriptions, and OpenTelemetry export is optional.",
  },
];

function HeroPreview(): ReactNode {
  const report = SAMPLE_REPORT;
  return (
    <div className="web-hero-preview" aria-label="Sample ShopGrade report preview">
      <div className="web-hero-preview__bar">
        <span className="web-hero-preview__dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="web-hero-preview__file">{SAMPLE_STOREFRONT_NAME} · sample audit</span>
        <Badge tone="lime" dot>
          Live preview
        </Badge>
      </div>
      <div className="web-hero-preview__top">
        <ScoreRing score={report.score.overall} label="Sample overall score" />
        <div className="web-hero-preview__summary">
          <div className="web-hero-preview__title-row">
            <h2>Storefront fundamentals are strong</h2>
            <GradePill grade={report.score.grade} />
          </div>
          <p>
            {report.summary.passed} checks passed, {report.summary.warnings} to improve, {report.summary.failed} failed and{" "}
            {report.summary.skipped} skipped on this synthetic sample storefront with a live runtime probe.
          </p>
          <div className="web-hero-preview__chips">
            <Badge tone="brand">Shopify detected</Badge>
            <Badge tone="neutral">Theme: {report.detection.theme.name ?? "unknown"}</Badge>
            <Badge tone="neutral">{report.detection.apps.length} apps found</Badge>
          </div>
        </div>
      </div>
      <div className="web-hero-preview__cats">
        <CategoryBars categories={report.score.categories} />
      </div>
    </div>
  );
}

export function LandingPage(): ReactNode {
  return (
    <div className="sg-scope web-page">
      <header className="web-nav">
        <div className="web-nav__inner">
          <a href="/" className="web-nav__brand" aria-label="ShopGrade home">
            <Logo />
          </a>
          <nav className="web-nav__links" aria-label="Primary">
            <button type="button" onClick={() => scrollToSection("features")}>
              Features
            </button>
            <button type="button" onClick={() => scrollToSection("how")}>
              How it works
            </button>
            <button type="button" onClick={() => scrollToSection("pricing")}>
              Pricing
            </button>
            <button type="button" onClick={() => scrollToSection("privacy")}>
              Privacy
            </button>
          </nav>
          <div className="web-nav__actions">
            <a className={buttonClassName({ variant: "ghost", size: "sm" })} href="/app?sample=1">
              Try sample
            </a>
            <a className={buttonClassName({ variant: "accent", size: "sm" })} href="/app">
              Open audit app
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="web-hero">
          <div className="web-hero__glow" aria-hidden="true" />
          <div className="web-container web-hero__grid">
            <div className="web-hero__copy">
              <span className="web-eyebrow">
                <span className="web-eyebrow__dot" aria-hidden="true" />
                Shopify storefront audits · local-first
              </span>
              <h1>
                Know exactly what is slowing your <span className="web-highlight">Shopify storefront</span> down.
              </h1>
              <p className="web-hero__lead">
                ShopGrade runs 40 weighted checks across performance, SEO, content, accessibility, Shopify hygiene and trust, then hands you a prioritized,
                evidence-backed fix list. No shopper data. No raw HTML leaving your browser by default.
              </p>
              <div className="web-hero__actions">
                <a className={buttonClassName({ variant: "accent", size: "lg" })} href="/app">
                  Run a free audit <IconArrowRight aria-hidden="true" />
                </a>
                <a className={buttonClassName({ variant: "secondary", size: "lg" })} href="/app?sample=1">
                  Try the sample report
                </a>
              </div>
              <ul className="web-hero__points">
                <li>
                  <IconCheck aria-hidden="true" /> Local history in IndexedDB
                </li>
                <li>
                  <IconCheck aria-hidden="true" /> Explicit consent before any AI call
                </li>
                <li>
                  <IconCheck aria-hidden="true" /> Workspaces, sharing and CLI are optional
                </li>
              </ul>
            </div>
            <HeroPreview />
          </div>
          <div className="web-container web-stats" aria-label="ShopGrade at a glance">
            <div>
              <strong>40</strong>
              <span>weighted checks</span>
            </div>
            <div>
              <strong>6</strong>
              <span>scored categories</span>
            </div>
            <div>
              <strong>0</strong>
              <span>shopper PII collected</span>
            </div>
            <div>
              <strong>3</strong>
              <span>ways to audit: URL, snapshot, sample</span>
            </div>
          </div>
        </section>

        <section className="web-section" id="features">
          <div className="web-container">
            <div className="web-section__head">
              <span className="web-eyebrow">Everything in one engine</span>
              <h2>Built for merchants, developers and agencies.</h2>
              <p>
                Every surface shares the same pure TypeScript audit engine, so a report from the CLI matches the extension and web app
                check for check.
              </p>
            </div>
            <div className="web-feature-grid">
              {FEATURES.map((feature) => (
                <article className="web-feature" key={feature.title}>
                  <span className="web-feature__icon" aria-hidden="true">
                    {feature.icon}
                  </span>
                  <h3>{feature.title}</h3>
                  <p>{feature.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="web-section web-section--tint" id="how">
          <div className="web-container">
            <div className="web-section__head">
              <span className="web-eyebrow">How it works</span>
              <h2>From storefront to fix list in three steps.</h2>
            </div>
            <div className="web-step-grid">
              {STEPS.map((step) => (
                <article className="web-step" key={step.number}>
                  <span className="web-step__number">{step.number}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="web-section" id="pricing">
          <div className="web-container">
            <div className="web-section__head">
              <span className="web-eyebrow">Simple limits</span>
              <h2>Start free. Upgrade when you need a team.</h2>
              <p>
                Plans below reflect the default backend limits. When you self-host, mock billing is available for evaluation and Stripe
                can be enabled for live subscriptions.
              </p>
            </div>
            <div className="web-pricing-grid">
              {PLANS.map((plan) => (
                <article className={cn("web-plan", plan.accent && "web-plan--accent")} key={plan.id}>
                  <div className="web-plan__head">
                    <span className="web-plan__name">{plan.name}</span>
                    {plan.accent ? <Badge tone="lime">Most popular</Badge> : null}
                  </div>
                  <div className="web-plan__price">
                    <strong>${plan.price}</strong>
                    <span>/ month</span>
                  </div>
                  <p className="web-plan__tagline">{plan.tagline}</p>
                  <ul className="web-plan__features">
                    {plan.features.map((feature) => (
                      <li key={feature}>
                        <IconCheck aria-hidden="true" /> {feature}
                      </li>
                    ))}
                  </ul>
                  <a
                    className={buttonClassName({ variant: plan.accent ? "accent" : "secondary", size: "md", block: true })}
                    href={plan.id === "free" ? "/app" : "/app?panel=workspace"}
                  >
                    {plan.cta}
                  </a>
                </article>
              ))}
            </div>
            <p className="web-pricing-note">
              AI review is optional and requires your own Ollama or OpenAI-compatible endpoint. Share-link expiry defaults to 30 days on
              Free, 90 days on Pro and 365 days on Agency.
            </p>
          </div>
        </section>

        <section className="web-section web-section--forest" id="privacy">
          <div className="web-container web-privacy-grid">
            <div>
              <span className="web-eyebrow web-eyebrow--light">Privacy by architecture</span>
              <h2>Your storefront data stays yours unless you choose otherwise.</h2>
              <p>
                Audits run in your browser. Reports store redacted URLs, evidence and scores, never raw HTML. Syncing to a workspace is an
                explicit setting, AI review requires a per-report consent checkbox, and anonymous analytics is off until you accept it.
              </p>
              <div className="web-privacy-actions">
                <a className={buttonClassName({ variant: "accent", size: "md" })} href="/privacy">
                  Read the privacy policy
                </a>
                <a className={buttonClassName({ variant: "ghost", size: "md" })} href="/terms">
                  Terms of service
                </a>
              </div>
            </div>
            <div className="web-privacy-cards">
              <div className="web-privacy-card">
                <IconShield aria-hidden="true" />
                <div>
                  <h3>Local-first storage</h3>
                  <p>Reports live in IndexedDB. Delete one report or clear everything from the workspace history.</p>
                </div>
              </div>
              <div className="web-privacy-card">
                <IconSpark aria-hidden="true" />
                <div>
                  <h3>Consent-gated AI</h3>
                  <p>Only non-PII findings and redacted URLs are sent. API keys stay in session storage for the tab.</p>
                </div>
              </div>
              <div className="web-privacy-card">
                <IconGlobe aria-hidden="true" />
                <div>
                  <h3>SSRF-safe proxy</h3>
                  <p>The backend blocks loopback, private IPs, odd ports and redirects to private hosts by default.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="web-section" id="faq">
          <div className="web-container web-faq">
            <div className="web-section__head">
              <span className="web-eyebrow">Common questions</span>
              <h2>Straight answers before you run an audit.</h2>
            </div>
            <div className="web-faq__list">
              {FAQS.map((item) => (
                <details key={item.q} className="web-faq__item">
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="web-cta-band">
          <div className="web-container web-cta-band__inner">
            <div>
              <h2>Ready to see what your storefront is really shipping?</h2>
              <p>Run the bundled sample storefront first. It takes one click and needs no backend.</p>
            </div>
            <div className="web-cta-band__actions">
              <Button variant="accent" size="lg" onClick={() => navigate("/app?sample=1")}>
                Open the sample audit
              </Button>
              <Button variant="secondary" size="lg" onClick={() => navigate("/app")}>
                Audit my storefront
              </Button>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
