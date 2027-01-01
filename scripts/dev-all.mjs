#!/usr/bin/env node
/**
 * One-command local launcher: infrastructure + database + worker + web + browser.
 *
 *   pnpm dev:all          (or: node scripts/dev-all.mjs)
 *
 * What it does, in order:
 *   1. Creates .env from .env.example (with a random AUTH_SECRET) when missing.
 *   2. Installs dependencies when node_modules is missing.
 *   3. Starts PostgreSQL (pgvector), Redis, Meilisearch and LocalStack via Docker Compose
 *      and waits until they are healthy.
 *   4. Applies Prisma migrations and seeds the demo users / 2,000-product catalog
 *      when the catalog is not populated yet (the seed is idempotent).
 *   5. Backfills Grade embeddings when OLLAMA_BASE_URL is configured and Ollama is reachable.
 *   6. Starts the BullMQ worker and the Next.js dev server, waits for /api/health/live
 *      and opens http://localhost:3000 in the default browser.
 *
 * Set NO_OPEN=1 to skip opening the browser. Press Ctrl+C to stop web + worker;
 * Docker infrastructure keeps running (stop it with: docker compose down).
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IS_WIN = process.platform === "win32";
const APP_URL = "http://localhost:3000";
const children = [];
let shuttingDown = false;

function log(message) {
  console.log(`\n[dev:all] ${message}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    const detail = options.capture
      ? `\n${result.stdout ?? ""}${result.stderr ?? ""}`.trim()
      : "";
    throw new Error(`\`${command} ${args.join(" ")}\` exited with code ${result.status}${detail}`);
  }
  return result;
}

function parseEnvFile(file) {
  const values = {};
  if (!existsSync(file)) return values;
  for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index === -1) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

async function waitFor(label, check, { timeoutMs, intervalMs = 1500 }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {
      // keep waiting
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function httpHealthy(url) {
  return fetch(url, { signal: AbortSignal.timeout(1500) })
    .then((response) => response.ok)
    .catch(() => false);
}

function ensureEnvFile() {
  const envPath = path.join(ROOT, ".env");
  if (!existsSync(envPath)) {
    if (!existsSync(path.join(ROOT, ".env.example"))) {
      throw new Error(".env is missing and .env.example was not found");
    }
    const secret = randomBytes(48).toString("base64");
    const content = readFileSync(path.join(ROOT, ".env.example"), "utf8")
      .replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET=${secret}`)
      .replace(/^SEED_ADMIN_PASSWORD=.*$/m, `SEED_ADMIN_PASSWORD=${randomBytes(24).toString("hex")}`)
      .replace(/^SEED_DEMO_PASSWORD=.*$/m, `SEED_DEMO_PASSWORD=${randomBytes(24).toString("hex")}`);
    writeFileSync(envPath, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
    log("Created .env from .env.example with a generated AUTH_SECRET.");
  }
  return parseEnvFile(envPath);
}

async function ensureInfrastructure() {
  const dockerCheck = run("docker", ["info"], { capture: true, allowFailure: true });
  if (dockerCheck.status !== 0) {
    throw new Error(
      "Docker is not running. Start Docker Desktop (or the Docker daemon) and run `pnpm dev:all` again.",
    );
  }
  log("Starting infrastructure (PostgreSQL + pgvector, Redis, Meilisearch, LocalStack)...");
  run("docker", [
    "compose",
    "up",
    "-d",
    "postgres",
    "redis",
    "meilisearch",
    "localstack",
  ]);
  log("Waiting for infrastructure to become healthy...");
  await waitFor(
    "PostgreSQL, Redis, Meilisearch and LocalStack",
    async () => {
      const pg = run(
        "docker",
        ["compose", "exec", "-T", "postgres", "pg_isready", "-U", "shopgrade", "-d", "shopgrade"],
        { capture: true, allowFailure: true },
      );
      const redis = run("docker", ["compose", "exec", "-T", "redis", "redis-cli", "ping"], {
        capture: true,
        allowFailure: true,
      });
      return (
        pg.status === 0 &&
        redis.status === 0 &&
        (await httpHealthy("http://localhost:7700/health")) &&
        (await httpHealthy("http://localhost:4566/_localstack/health"))
      );
    },
    { timeoutMs: 120_000 },
  );
}

async function ensureDatabase() {
  log("Applying database migrations...");
  run("pnpm", ["db:migrate"]);

  const countResult = run(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "shopgrade",
      "-d",
      "shopgrade",
      "-tAc",
      "select count(*) from \"Product\" where status = 'ACTIVE'",
    ],
    { capture: true, allowFailure: true },
  );
  const activeProducts = Number.parseInt((countResult.stdout ?? "").trim(), 10);
  if (countResult.status === 0 && Number.isFinite(activeProducts) && activeProducts >= 100) {
    log(`Catalog already seeded (${activeProducts} active products); skipping seed.`);
    return;
  }
  log("Seeding demo users, shipping rules and the 2,000-product catalog...");
  run("pnpm", ["db:seed"]);
}

async function ensureEmbeddings(env) {
  const baseUrl = (env.OLLAMA_BASE_URL || "").replace(/\/+$/, "");
  if (!baseUrl) {
    log("OLLAMA_BASE_URL is not set; Grade will use deterministic tool calls and lexical search.");
    return;
  }
  if (!(await httpHealthy(`${baseUrl}/api/tags`))) {
    log(`Ollama is not reachable at ${baseUrl}; skipping embeddings (search falls back to lexical).`);
    return;
  }
  log("Ollama detected; backfilling Grade embeddings for changed products...");
  const result = run("pnpm", ["catalog:embed"], { allowFailure: true });
  if (result.status !== 0) {
    log("Embedding backfill failed; continuing without new vectors (lexical fallback stays active).");
  }
}

function startProcess(name, command, args) {
  log(`Starting ${name}...`);
  const child = spawn(command, args, {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, FORCE_COLOR: "1" },
    detached: !IS_WIN,
  });
  const prefix = `[${name}]`;
  const pipe = (stream, target) => {
    stream.setEncoding("utf8");
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim()) target.write(`${prefix} ${line}\n`);
      }
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    if (code !== 0 && signal !== "SIGTERM") {
      console.error(`\n[dev:all] ${name} exited unexpectedly (code=${code}, signal=${signal}).`);
      shutdown(code ?? 1);
    }
  });
  children.push({ name, child });
  return child;
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) {
    try {
      if (!IS_WIN && child.pid) process.kill(-child.pid, "SIGTERM");
      else child.kill("SIGTERM");
    } catch {
      // already gone
    }
  }
  const timer = setTimeout(() => {
    for (const { child } of children) {
      try {
        if (!IS_WIN && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // already gone
      }
    }
    process.exit(exitCode);
  }, 3000);
  timer.unref();
  if (children.length === 0) process.exit(exitCode);
}

function openBrowser(url) {
  if (process.env.NO_OPEN === "1") return;
  try {
    const command = IS_WIN ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
    const args = IS_WIN ? ["/c", "start", "", url] : [url];
    const opener = spawn(command, args, { stdio: "ignore", detached: true });
    opener.on("error", () => console.log(`[dev:all] Open ${url} in your browser.`));
    opener.unref();
  } catch {
    console.log(`[dev:all] Open ${url} in your browser.`);
  }
}

async function main() {
  process.chdir(ROOT);
  process.on("SIGINT", () => {
    log("Stopping web and worker...");
    shutdown(0);
  });
  process.on("SIGTERM", () => {
    shutdown(0);
  });

  const env = ensureEnvFile();
  if (!existsSync(path.join(ROOT, "node_modules"))) {
    log("Installing dependencies...");
    run("pnpm", ["install"]);
  }

  await ensureInfrastructure();
  await ensureDatabase();
  await ensureEmbeddings(env);

  const webAlreadyRunning = await httpHealthy(`${APP_URL}/api/health/live`);
  if (webAlreadyRunning) {
    log(`Web app is already running at ${APP_URL}; not starting a second Next.js server.`);
  } else {
    startProcess("web", "pnpm", ["dev"]);
  }
  startProcess("worker", "pnpm", ["worker"]);

  if (!webAlreadyRunning) {
    log("Waiting for the web app to respond...");
    await waitFor("the web app", () => httpHealthy(`${APP_URL}/api/health/live`), {
      timeoutMs: 120_000,
      intervalMs: 1000,
    });
  }

  log(`ShopGrade is running at ${APP_URL}`);
  console.log(`[dev:all]   Storefront : ${APP_URL}`);
  console.log(`[dev:all]   Grade      : ${APP_URL}/assistant`);
  console.log(`[dev:all]   Admin      : ${APP_URL}/admin  (admin@shopgrade.local; use private SEED_ADMIN_PASSWORD)`);
  console.log(`[dev:all]   Health     : ${APP_URL}/api/health`);
  console.log("[dev:all] Press Ctrl+C to stop web and worker.\n");
  openBrowser(APP_URL);

  // Keep the launcher alive while web/worker run.
  await new Promise(() => {});
}

main().catch((error) => {
  console.error(`\n[dev:all] ${error instanceof Error ? error.message : String(error)}`);
  shutdown(1);
});
