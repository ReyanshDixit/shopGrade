import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../Button";
import { IconArrowRight } from "../icons";

const meta: Meta<typeof Button> = {
  title: "Foundations/Button",
  component: Button,
  args: {
    children: "Run audit",
    variant: "primary",
    size: "md",
  },
  argTypes: {
    variant: { control: "select", options: ["primary", "accent", "secondary", "ghost", "danger"] },
    size: { control: "select", options: ["sm", "md", "lg", "icon"] },
  },
};

export default meta;
type Story = StoryObj<typeof Button>;

export const Primary: Story = {};

export const Accent: Story = { args: { variant: "accent", children: "Audit this storefront" } };

export const Secondary: Story = { args: { variant: "secondary", children: "Export Markdown" } };

export const Ghost: Story = { args: { variant: "ghost", children: "Cancel" } };

export const Danger: Story = { args: { variant: "danger", children: "Delete workspace" } };

export const Loading: Story = { args: { loading: true, loadingLabel: "Auditing storefront" } };

export const WithIcon: Story = {
  args: { variant: "accent", icon: <IconArrowRight />, children: "Open report" },
};

export const AllVariants: Story = {
  render: () => (
    <div className="sg-scope sg-stack" style={{ gap: 18 }}>
      {(["primary", "accent", "secondary", "ghost", "danger"] as const).map((variant) => (
        <div className="sg-row" key={variant}>
          <Button variant={variant} size="sm">
            Small {variant}
          </Button>
          <Button variant={variant} size="md">
            Medium {variant}
          </Button>
          <Button variant={variant} size="lg">
            Large {variant}
          </Button>
          <Button variant={variant} loading loadingLabel="Working" />
          <Button variant={variant} disabled>
            Disabled
          </Button>
        </div>
      ))}
    </div>
  ),
};
