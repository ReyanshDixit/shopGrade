import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";

const preview: Preview = {
  parameters: {
    layout: "padded",
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    backgrounds: {
      default: "ivory",
      values: [
        { name: "ivory", value: "#f7f5ef" },
        { name: "forest", value: "#0f3d2e" },
      ],
    },
  },
};

export default preview;
