import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge, GradePill, ImpactBadge, StatusBadge } from "../Badge";
import { ScoreRing } from "../ScoreRing";
import { CategoryBars } from "../CategoryBars";
import { Spinner, EmptyState, Callout } from "../Feedback";
import { Button } from "../Button";
import { sampleReport } from "./fixtures";

const meta: Meta = {
  title: "Foundations/Tokens & feedback",
};

export default meta;
type Story = StoryObj;

export const Badges: Story = {
  render: () => (
    <div className="sg-scope sg-stack" style={{ gap: 16 }}>
      <div className="sg-row">
        <Badge>Neutral</Badge>
        <Badge tone="brand" dot>
          Brand
        </Badge>
        <Badge tone="lime">Lime</Badge>
        <Badge tone="pass" dot>
          Pass
        </Badge>
        <Badge tone="warn" dot>
          Warn
        </Badge>
        <Badge tone="fail" dot>
          Fail
        </Badge>
        <Badge tone="skip" dot>
          Skip
        </Badge>
      </div>
      <div className="sg-row">
        {(["pass", "warn", "fail", "skip"] as const).map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </div>
      <div className="sg-row">
        {(["critical", "high", "medium", "low"] as const).map((impact) => (
          <ImpactBadge key={impact} impact={impact} />
        ))}
      </div>
      <div className="sg-row">
        {(["A", "B", "C", "D", "F"] as const).map((grade) => (
          <GradePill key={grade} grade={grade} />
        ))}
      </div>
      <div className="sg-row">
        <Spinner label="Auditing storefront" />
      </div>
    </div>
  ),
};

export const ScoreRings: Story = {
  render: () => (
    <div className="sg-scope sg-row" style={{ gap: 28 }}>
      <ScoreRing score={93} />
      <ScoreRing score={72} />
      <ScoreRing score={41} />
      <ScoreRing score={68} size="sm" />
    </div>
  ),
};

export const CategoryBarsStory: Story = {
  name: "Category bars",
  render: () => (
    <div className="sg-scope" style={{ maxWidth: 520 }}>
      <CategoryBars categories={sampleReport.score.categories} />
    </div>
  ),
};

export const Callouts: Story = {
  render: () => (
    <div className="sg-scope sg-stack" style={{ maxWidth: 640 }}>
      <Callout tone="success" title="No failed or warning checks">
        Every evaluated check passed in this run.
      </Callout>
      <Callout tone="info" title="Snapshot mode">
        Field metrics were not measured, so five performance checks were skipped without penalty.
      </Callout>
      <Callout tone="warn" title="Needs attention">
        Three checks are close to the limit.
      </Callout>
      <Callout tone="danger" title="Critical findings to fix first">
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          <li>Search indexability</li>
          <li>Mixed content</li>
        </ul>
      </Callout>
      <Callout tone="brand" title="Privacy-first">
        Only non-PII findings leave the device when AI review is enabled with explicit consent.
      </Callout>
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <div className="sg-scope" style={{ maxWidth: 560 }}>
      <EmptyState
        title="No audits yet"
        text="Run an audit on a live storefront or paste an HTML snapshot. Reports stay in your browser unless you share them."
        action={
          <Button variant="accent" size="sm">
            Run first audit
          </Button>
        }
      />
    </div>
  ),
};
