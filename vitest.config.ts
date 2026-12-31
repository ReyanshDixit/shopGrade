import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
const prismaGenerated = existsSync(new URL("./node_modules/.prisma/client/default.js", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      ...(prismaGenerated ? {} : { "@prisma/client": fileURLToPath(new URL("./tests/helpers/prisma-client-stub.ts", import.meta.url)) }),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      reporter: ["text", "lcov"],
    },
  },
});
