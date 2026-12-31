import { useCallback, useEffect, useState } from "react";
import { ConsentBanner, buttonClassName } from "@shopgrade/ui";
import { resolveBackendBase } from "./lib/backend";
import { currentLocation, navigate, parseRoute, type Route } from "./lib/router";
import { readConsent, writeConsent } from "./lib/storage";
import { AppPage } from "./pages/AppPage";
import { ComparePage } from "./pages/ComparePage";
import { LandingPage } from "./pages/LandingPage";
import { LegalPage } from "./pages/LegalPage";
import { ReportPage } from "./pages/ReportPage";

function backendOverrideInSearch(): boolean {
  return new URLSearchParams(window.location.search).has("backend");
}

function NotFoundPage(): React.ReactNode {
  return (
    <div className="sg-scope web-page">
      <main className="web-container web-not-found">
        <span className="web-eyebrow">404</span>
        <h1>That page does not exist.</h1>
        <p>The link may be old or mistyped. Head back to the product site or open the audit workspace.</p>
        <div className="web-not-found__actions">
          <a className={buttonClassName({ variant: "primary", size: "md" })} href="/app">
            Open audit workspace
          </a>
          <a className={buttonClassName({ variant: "secondary", size: "md" })} href="/">
            Go to home
          </a>
        </div>
      </main>
    </div>
  );
}

export function App(): React.ReactNode {
  const [route, setRoute] = useState<Route>(() => parseRoute(currentLocation()));
  const [backendBase, setBackendBase] = useState<string>(() => resolveBackendBase());
  const [consent, setConsent] = useState(() => readConsent());
  const [analyticsDraft, setAnalyticsDraft] = useState<boolean>(() => readConsent()?.analytics ?? false);

  useEffect(() => {
    const onLocationChange = () => {
      setRoute(parseRoute(currentLocation()));
      if (backendOverrideInSearch()) {
        const resolved = resolveBackendBase();
        setBackendBase((current) => (current === resolved ? current : resolved));
      }
    };
    window.addEventListener("popstate", onLocationChange);
    window.addEventListener("shopgrade:navigate", onLocationChange);
    return () => {
      window.removeEventListener("popstate", onLocationChange);
      window.removeEventListener("shopgrade:navigate", onLocationChange);
    };
  }, []);

  useEffect(() => {
    // Keep internal links as real anchors (middle-click, copy link, SEO) while
    // turning plain left clicks into History API navigation that preserves the
    // in-memory backend connection.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("//")) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return;
      event.preventDefault();
      navigate(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (route.name === "landing") return;
    window.scrollTo(0, 0);
  }, [route]);

  const handleBackendChange = useCallback((base: string) => {
    setBackendBase(base);
  }, []);

  const handleConsent = useCallback((analytics: boolean) => {
    writeConsent(analytics);
    setConsent(readConsent());
    setAnalyticsDraft(analytics);
  }, []);

  let page: React.ReactNode;
  switch (route.name) {
    case "landing":
      page = <LandingPage />;
      break;
    case "app":
      page = <AppPage backendBase={backendBase} onBackendChange={handleBackendChange} query={route.query} />;
      break;
    case "compare":
      page = <ComparePage query={route.query} />;
      break;
    case "report":
      page = <ReportPage id={route.id} query={route.query} backendBase={backendBase} />;
      break;
    case "privacy":
      page = <LegalPage kind="privacy" />;
      break;
    case "terms":
      page = <LegalPage kind="terms" />;
      break;
    default:
      page = <NotFoundPage />;
  }

  return (
    <>
      {page}
      {!consent ? (
        <ConsentBanner
          analytics={analyticsDraft}
          onAnalyticsChange={setAnalyticsDraft}
          onAccept={() => handleConsent(true)}
          onReject={() => handleConsent(false)}
          onSave={() => handleConsent(analyticsDraft)}
        />
      ) : null}
    </>
  );
}
