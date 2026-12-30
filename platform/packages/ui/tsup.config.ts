import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "es2022",
  jsx: "automatic",
  dts: false,
  clean: false,
  sourcemap: false,
  splitting: false,
  treeshake: true,
  external: ["react", "react-dom", "react/jsx-runtime", "@shopgrade/core"],
});
