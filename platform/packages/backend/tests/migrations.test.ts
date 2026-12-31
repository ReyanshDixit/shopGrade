import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import {
  MIGRATION_ADVISORY_LOCK_KEY,
  MIGRATION_LEDGER_TABLE,
  checksumSql,
  defaultMigrationsDir,
  discoverMigrations,
  runMigrations,
} from "../src/migrations";

interface RecordedQuery {
  text: string;
  params?: unknown[];
}

interface FakeState {
  ledger: Map<string, { name: string; checksum: string }>;
  queries: RecordedQuery[];
  failSqlIncludes?: string;
  released: number;
}

function makeFakePool(state: FakeState): Pick<Pool, "connect"> {
  return {
    async connect() {
      return {
        async query(text: string, params?: unknown[]) {
          state.queries.push({ text, params });
          const trimmed = text.trim();
          if (trimmed.startsWith(`CREATE TABLE IF NOT EXISTS ${MIGRATION_LEDGER_TABLE}`)) {
            return { rows: [], rowCount: 0 };
          }
          if (trimmed.startsWith(`SELECT version, checksum FROM ${MIGRATION_LEDGER_TABLE}`)) {
            const rows = [...state.ledger.entries()].map(([version, entry]) => ({
              version,
              checksum: entry.checksum,
            }));
            return { rows, rowCount: rows.length };
          }
          if (trimmed.startsWith(`INSERT INTO ${MIGRATION_LEDGER_TABLE}`)) {
            state.ledger.set(String(params?.[0]), {
              name: String(params?.[1]),
              checksum: String(params?.[2]),
            });
            return { rows: [], rowCount: 1 };
          }
          if (state.failSqlIncludes && trimmed.includes(state.failSqlIncludes)) {
            throw new Error("simulated migration failure");
          }
          return { rows: [], rowCount: 0 };
        },
        release() {
          state.released += 1;
        },
      };
    },
  } as unknown as Pick<Pool, "connect">;
}

function newState(): FakeState {
  return { ledger: new Map(), queries: [], released: 0 };
}

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("versioned Postgres migrations", () => {
  it("discovers the bundled migrations in numeric order with checksums", () => {
    const migrations = discoverMigrations();
    expect(migrations.map((migration) => migration.filename)).toEqual([
      "0001_init.sql",
      "0002_billing_events.sql",
      "0003_workspace_members_api_keys.sql",
    ]);
    expect(migrations.map((migration) => migration.version)).toEqual(["0001", "0002", "0003"]);
    expect(new Set(migrations.map((migration) => migration.checksum)).size).toBe(3);
    for (const migration of migrations) {
      expect(migration.checksum).toBe(checksumSql(migration.sql));
      expect(migration.sql).toMatch(/CREATE TABLE IF NOT EXISTS/);
    }
    const [init, billing, access] = migrations;
    expect(init?.sql).toContain("sg_workspaces");
    expect(init?.sql).toContain("sg_audits");
    expect(init?.sql).toContain("sg_shares");
    expect(init?.sql).toContain("sg_usage");
    expect(init?.sql).toContain("sg_annotations");
    expect(billing?.sql).toContain("sg_billing_events");
    expect(access?.sql).toContain("sg_workspace_members");
    expect(access?.sql).toContain("sg_workspace_invites");
    expect(access?.sql).toContain("sg_workspace_api_keys");
    expect(defaultMigrationsDir()).toBe(fileURLToPath(new URL("../migrations", import.meta.url)));
  });

  it("sorts migrations numerically and ignores unrelated files", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sg-migrations-"));
    tmpDirs.push(dir);
    fs.writeFileSync(path.join(dir, "0010_ten.sql"), "SELECT 10;");
    fs.writeFileSync(path.join(dir, "0002_two.sql"), "SELECT 2;");
    fs.writeFileSync(path.join(dir, "README.md"), "not a migration");
    fs.writeFileSync(path.join(dir, "not-a-migration.sql"), "SELECT 0;");
    const migrations = discoverMigrations(dir);
    expect(migrations.map((migration) => migration.filename)).toEqual(["0002_two.sql", "0010_ten.sql"]);
  });

  it("rejects duplicate numeric versions", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sg-migrations-"));
    tmpDirs.push(dir);
    fs.writeFileSync(path.join(dir, "0001_first.sql"), "SELECT 1;");
    fs.writeFileSync(path.join(dir, "1_second.sql"), "SELECT 2;");
    expect(() => discoverMigrations(dir)).toThrowError(/Duplicate migration version/);
  });

  it("applies pending migrations once inside transactions under an advisory lock", async () => {
    const state = newState();
    const pool = makeFakePool(state);
    const first = await runMigrations(pool);
    expect(first.applied).toEqual(["0001_init.sql", "0002_billing_events.sql", "0003_workspace_members_api_keys.sql"]);
    expect(first.skipped).toEqual([]);
    expect([...state.ledger.keys()].sort()).toEqual(["0001", "0002", "0003"]);
    expect(state.released).toBe(1);

    const lockQuery = state.queries.find((query) => query.text.startsWith("SELECT pg_advisory_lock"));
    expect(lockQuery?.params).toEqual([MIGRATION_ADVISORY_LOCK_KEY]);
    const unlockQuery = state.queries.find((query) => query.text.startsWith("SELECT pg_advisory_unlock"));
    expect(unlockQuery?.params).toEqual([MIGRATION_ADVISORY_LOCK_KEY]);
    const begins = state.queries.filter((query) => query.text === "BEGIN");
    const commits = state.queries.filter((query) => query.text === "COMMIT");
    expect(begins).toHaveLength(3);
    expect(commits).toHaveLength(3);

    // Ledger insert must happen between BEGIN and COMMIT for each migration.
    const firstBegin = state.queries.findIndex((query) => query.text === "BEGIN");
    const firstInsert = state.queries.findIndex((query) => query.text.startsWith(`INSERT INTO ${MIGRATION_LEDGER_TABLE}`));
    const firstCommit = state.queries.findIndex((query) => query.text === "COMMIT");
    expect(firstBegin).toBeGreaterThanOrEqual(0);
    expect(firstInsert).toBeGreaterThan(firstBegin);
    expect(firstCommit).toBeGreaterThan(firstInsert);

    // Second boot records nothing new and executes no migration SQL.
    state.queries = [];
    const second = await runMigrations(pool);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(["0001_init.sql", "0002_billing_events.sql", "0003_workspace_members_api_keys.sql"]);
    expect(state.queries.some((query) => query.text === "BEGIN")).toBe(false);
    expect(state.ledger.size).toBe(3);
  });

  it("adopts databases that already have the sg_* tables by recording 0001 idempotently", async () => {
    const state = newState();
    const pool = makeFakePool(state);
    // Simulate an older deployment where the inline SCHEMA created tables but no ledger exists.
    await runMigrations(pool);
    // Clear ledger to mimic a legacy database, then run again: 0001 must not fail on existing tables.
    state.ledger.clear();
    const rerun = await runMigrations(pool);
    expect(rerun.applied).toEqual(["0001_init.sql", "0002_billing_events.sql", "0003_workspace_members_api_keys.sql"]);
    const migrationSql = discoverMigrations().map((migration) => migration.sql).join("\n");
    for (const statement of ["CREATE TABLE IF NOT EXISTS sg_workspaces", "CREATE TABLE IF NOT EXISTS sg_billing_events", "CREATE TABLE IF NOT EXISTS sg_workspace_api_keys"]) {
      expect(migrationSql).toContain(statement);
    }
  });

  it("applies only missing migrations when the ledger is partially populated", async () => {
    const migrations = discoverMigrations();
    const state = newState();
    state.ledger.set("0001", { name: "init", checksum: migrations[0]!.checksum });
    const result = await runMigrations(makeFakePool(state));
    expect(result.skipped).toEqual(["0001_init.sql"]);
    expect(result.applied).toEqual(["0002_billing_events.sql", "0003_workspace_members_api_keys.sql"]);
    expect(state.ledger.size).toBe(3);
  });

  it("fails when an applied migration was edited after apply", async () => {
    const state = newState();
    state.ledger.set("0001", { name: "init", checksum: "tampered" });
    await expect(runMigrations(makeFakePool(state))).rejects.toThrowError(/modified after it was applied/);
    expect(state.released).toBe(1);
    expect(state.queries.some((query) => query.text.startsWith("SELECT pg_advisory_unlock"))).toBe(true);
  });

  it("rolls back a failing migration, releases the lock and leaves it pending for retry", async () => {
    const state = newState();
    state.failSqlIncludes = "sg_workspace_api_keys";
    await expect(runMigrations(makeFakePool(state))).rejects.toThrowError(/simulated migration failure/);
    expect(state.ledger.has("0001")).toBe(true);
    expect(state.ledger.has("0002")).toBe(true);
    expect(state.ledger.has("0003")).toBe(false);
    expect(state.released).toBe(1);
    expect(state.queries.some((query) => query.text === "ROLLBACK")).toBe(true);
    expect(state.queries.some((query) => query.text.startsWith("SELECT pg_advisory_unlock"))).toBe(true);

    state.failSqlIncludes = undefined;
    state.queries = [];
    const retry = await runMigrations(makeFakePool(state));
    expect(retry.skipped).toEqual(["0001_init.sql", "0002_billing_events.sql"]);
    expect(retry.applied).toEqual(["0003_workspace_members_api_keys.sql"]);
    expect(state.ledger.size).toBe(3);
  });
});
