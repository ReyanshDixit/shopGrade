import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    background: "src/background.ts",
    content: "src/content.ts",
  },
  format: ["iife"],
  outDir: "dist/scripts",
  platform: "browser",
  target: "es2022",
  dts: false,
  clean: true,
  sourcemap: false,
  outExtension: () => ({ js: ".js" }),
  splitting: false,
  minify: true,
  treeshake: true,
});
