import type { Meta, StoryObj } from "@storybook/react-vite";
import { ReportView } from "../ReportView";
import { Button } from "../Button";
import { sampleReport, sampleReportWithAi, snapshotReport, weakReport } from "./fixtures";

const meta: Meta<typeof ReportView> = {
  title: "Reports/ReportView",
  component: ReportView,
  parameters: { layout: "padded" },
};

export default meta;
type Story = StoryObj<typeof ReportView>;

export const HealthyStorefront: Story = {
  args: {
    report: sampleReport,
    actions: (
      <>
        <Button variant="secondary" size="sm">
          Export Markdown
        </Button>
        <Button variant="primary" size="sm">
          Share report
        </Button>
      </>
    ),
  },
};

export const HealthyWithAiReview: Story = {
  args: {
    report: sampleReportWithAi,
  },
};

export const WeakStorefront: Story = {
  args: {
    report: weakReport,
  },
};

export const SnapshotMode: Story = {
  args: {
    report: snapshotReport,
  },
};

export const WhitelabelAgencyReport: Story = {
  args: {
    report: snapshotReport,
    brandName: "Moss & Co. Commerce",
    showBranding: false,
  },
};
