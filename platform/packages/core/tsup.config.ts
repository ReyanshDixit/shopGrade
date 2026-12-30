import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "es2022",
  dts: false,
  clean: false,
  sourcemap: false,
  splitting: false,
  treeshake: true,
});
