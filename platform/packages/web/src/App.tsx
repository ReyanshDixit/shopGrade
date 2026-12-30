import { useCallback, useEffect, useState } from "react";
import { ConsentBanner, buttonClassName } from "@shopgrade/ui";
import { resolveBackendBase } from "./lib/backend";
import { parseRoute, type Route } from "./lib/router";
import { readConsent, writeConsent } from "./lib/storage";
import { AppPage } from "./pages/AppPage";
import { LandingPage } from "./pages/LandingPage";
import { LegalPage } from "./pages/LegalPage";
import { ReportPage } from "./pages/ReportPage";

function backendOverrideFromHash(): string | null {
  const raw = window.location.hash.replace(/^#/, "");
  const index = raw.indexOf("?");
  if (index === -1) return null;
  const params = new URLSearchParams(raw.slice(index + 1));
  if (!params.has("backend")) return null;
  return params.get("backend") ?? "";
}

function NotFoundPage(): React.ReactNode {
  return (
    <div className="sg-scope web-page">
      <main className="web-container web-not-found">
        <span className="web-eyebrow">404</span>
        <h1>That page does not exist.</h1>
        <p>The link may be old or mistyped. Head back to the product site or open the audit workspace.</p>
        <div className="web-not-found__actions">
          <a className={buttonClassName({ variant: "primary", size: "md" })} href="#/app">
            Open audit workspace
          </a>
          <a className={buttonClassName({ variant: "secondary", size: "md" })} href="#/">
            Go to home
          </a>
        </div>
      </main>
    </div>
  );
}

export function App(): React.ReactNode {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [backendBase, setBackendBase] = useState<string>(() => resolveBackendBase());
  const [consent, setConsent] = useState(() => readConsent());
  const [analyticsDraft, setAnalyticsDraft] = useState<boolean>(() => readConsent()?.analytics ?? false);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseRoute(window.location.hash));
      if (backendOverrideFromHash() !== null) {
        const resolved = resolveBackendBase();
        setBackendBase((current) => (current === resolved ? current : resolved));
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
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
