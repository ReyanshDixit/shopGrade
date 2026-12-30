import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  dts: false,
  clean: false,
  sourcemap: false,
  splitting: false,
  treeshake: true,
});
