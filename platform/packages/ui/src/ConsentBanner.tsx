import { useId } from "react";
import { cn } from "./cn";
import { Button } from "./Button";
import { Toggle } from "./Fields";
import { IconShield } from "./icons";

export interface ConsentBannerProps {
  analytics: boolean;
  onAnalyticsChange(next: boolean): void;
  onAccept(): void;
  onReject(): void;
  onSave?(): void;
  privacyHref?: string;
  termsHref?: string;
  dock?: boolean;
  title?: string;
  description?: string;
  className?: string;
}

export function ConsentBanner({
  analytics,
  onAnalyticsChange,
  onAccept,
  onReject,
  onSave,
  privacyHref = "#/privacy",
  termsHref = "#/terms",
  dock = true,
  title = "Your storefront data stays yours",
  description = "ShopGrade stores audits in your browser by default. Necessary storage keeps the app working; optional analytics records anonymous, aggregated usage counts to improve the product. We never collect shopper PII, page HTML or form data.",
  className,
}: ConsentBannerProps) {
  const titleId = useId();
  const analyticsId = useId();
  const descriptionId = useId();
  return (
    <section
      className={cn("sg-consent", dock && "sg-consent--dock", className)}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <h2 className="sg-consent__title" id={titleId}>
        <IconShield aria-hidden="true" />
        {title}
      </h2>
      <p className="sg-consent__text" id={descriptionId}>
        {description}{" "}
        <a className="sg-consent__link" href={privacyHref}>
          Privacy policy
        </a>{" "}
        ·{" "}
        <a className="sg-consent__link" href={termsHref}>
          Terms
        </a>
      </p>
      <div className="sg-consent__row">
        <span>
          <span className="sg-consent__row-name" style={{ display: "block" }}>
            Necessary storage
          </span>
          <span className="sg-consent__row-desc">Local audit history, settings and consent choice</span>
        </span>
        <Toggle checked hideLabel label="Necessary storage (always on)" onChange={() => undefined} disabled />
      </div>
      <div className="sg-consent__row">
        <span>
          <span className="sg-consent__row-name" style={{ display: "block" }}>
            Anonymous analytics
          </span>
          <span className="sg-consent__row-desc">Aggregated event counts only; no URLs, HTML or identifiers</span>
        </span>
        <Toggle
          id={analyticsId}
          checked={analytics}
          onChange={onAnalyticsChange}
          label="Anonymous analytics"
          description="Aggregated event counts only"
          hideLabel
        />
      </div>
      <div className="sg-consent__actions">
        <Button variant="primary" size="sm" onClick={onAccept}>
          Accept all
        </Button>
        <Button variant="secondary" size="sm" onClick={onReject}>
          Reject non-essential
        </Button>
        {onSave ? (
          <Button variant="ghost" size="sm" onClick={onSave}>
            Save choices
          </Button>
        ) : null}
      </div>
    </section>
  );
}
