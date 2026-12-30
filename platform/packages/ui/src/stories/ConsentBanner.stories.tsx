import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConsentBanner } from "../ConsentBanner";

const meta: Meta<typeof ConsentBanner> = {
  title: "Patterns/ConsentBanner",
  component: ConsentBanner,
  parameters: { layout: "centered" },
};

export default meta;
type Story = StoryObj<typeof ConsentBanner>;

function InteractiveConsentBanner() {
  const [analytics, setAnalytics] = useState(false);
  const [choice, setChoice] = useState<"none" | "all" | "essential" | "custom">("none");
  return (
    <div className="sg-scope" style={{ minHeight: 460, width: 460 }}>
      <p className="sg-small sg-muted">Current choice: {choice}</p>
      <ConsentBanner
        dock={false}
        analytics={analytics}
        onAnalyticsChange={setAnalytics}
        onAccept={() => {
          setAnalytics(true);
          setChoice("all");
        }}
        onReject={() => {
          setAnalytics(false);
          setChoice("essential");
        }}
        onSave={() => setChoice(analytics ? "all" : "custom")}
      />
    </div>
  );
}

export const Interactive: Story = {
  render: () => <InteractiveConsentBanner />,
};
