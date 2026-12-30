import fs from "node:fs";
import path from "node:path";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { startTelemetry } from "./telemetry";

/**
 * Loads a local .env file for `pnpm dev` and direct `node dist/server.js` runs.
 * Variables already present in the process environment win, so Docker, CI and
 * shell overrides are never replaced by file values.
 */
function loadLocalEnv(): void {
  const candidates = [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "../../.env")];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    process.loadEnvFile(file);
    return;
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  const config = loadConfig(process.env);
  const telemetry = await startTelemetry(config.telemetry);
  const app = await buildApp({ config, telemetry });

  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, "shutting down ShopGrade backend");
    try {
      await app.close();
      await telemetry.shutdown();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, "graceful shutdown failed");
      process.exit(1);
    }
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({ port: config.port, host: config.host });
    app.log.info(`ShopGrade backend listening on http://${config.host}:${config.port}`);
    if (config.databaseUrl) app.log.info("Repository: Postgres");
    else app.log.warn("Repository: in-memory (data is lost on restart). Set DATABASE_URL for persistence.");
    if (config.billing.provider === "mock") app.log.info("Billing: mock provider (no real payments). Set BILLING_PROVIDER=stripe for production.");
    if (config.allowPrivateProxy) app.log.warn("ALLOW_PRIVATE_PROXY=true: the URL proxy can reach loopback and private addresses. Never use this in public production.");
    if (!config.ai.endpoint) app.log.info("AI review: disabled (set AI_ENDPOINT to enable the ai.review procedure).");
    if (config.telemetry.endpoint) app.log.info(`OpenTelemetry: exporting to ${config.telemetry.endpoint}`);
  } catch (error) {
    app.log.error({ err: error }, "failed to start server");
    process.exit(1);
  }
}

void main();
