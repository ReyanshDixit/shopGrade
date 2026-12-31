import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";

export const MIGRATION_LEDGER_TABLE = "sg_schema_migrations";
/** Stable pg_advisory_lock key derived from "SGMI" (ShopGrade migrations). */
export const MIGRATION_ADVISORY_LOCK_KEY = 0x53474d49;

const MIGRATION_FILE = /^(\d+)_([A-Za-z0-9_-]+)\.sql$/;

export interface Migration {
  /** Numeric version exactly as written in the filename, e.g. "0001". */
  version: string;
  /** Human-readable suffix of the filename, e.g. "init". */
  name: string;
  filename: string;
  sql: string;
  /** SHA-256 hex digest of the SQL contents, used to detect edits after apply. */
  checksum: string;
}

export interface DiscoverMigrationsOptions {
  migrationsDir?: string;
}

export interface MigrationLogger {
  info(message: string, details?: Record<string, unknown>): void;
}

export interface RunMigrationsOptions extends DiscoverMigrationsOptions {
  logger?: MigrationLogger | ((message: string) => void);
}

export interface MigrationRunResult {
  /** Filenames applied during this run, in order. */
  applied: string[];
  /** Filenames already recorded in the ledger and verified by checksum. */
  skipped: string[];
  /** All discovered migrations in execution order. */
  migrations: Migration[];
}

export function checksumSql(sql: string): string {
  return createHash("sha256").update(sql, "utf8").digest("hex");
}

/**
 * Default migrations directory. Works both from `src/migrations.ts` (tsx/vitest)
 * and from bundled `dist/*.js`: in both cases `../migrations` resolves to
 * `packages/backend/migrations`.
 */
export function defaultMigrationsDir(): string {
  return fileURLToPath(new URL("../migrations", import.meta.url));
}

/**
 * Reads and validates `NNNN_name.sql` files from disk, sorted by numeric
 * version. Duplicate version numbers or malformed filenames fail loudly.
 */
export function discoverMigrations(migrationsDir: string = defaultMigrationsDir()): Migration[] {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }
  const entries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  const migrations: Migration[] = [];
  const seenVersions = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const match = MIGRATION_FILE.exec(entry.name);
    if (!match) continue;
    const version = match[1]!;
    const name = match[2]!;
    const numericVersion = Number.parseInt(version, 10);
    if (!Number.isFinite(numericVersion) || numericVersion <= 0) {
      throw new Error(`Invalid migration version in ${entry.name}`);
    }
    const normalizedVersion = String(numericVersion);
    const previous = seenVersions.get(normalizedVersion);
    if (previous) {
      throw new Error(`Duplicate migration version ${version} in ${previous} and ${entry.name}`);
    }
    seenVersions.set(normalizedVersion, entry.name);
    const sql = fs.readFileSync(path.join(migrationsDir, entry.name), "utf8");
    migrations.push({ version, name, filename: entry.name, sql, checksum: checksumSql(sql) });
  }
  migrations.sort((a, b) => {
    const diff = Number.parseInt(a.version, 10) - Number.parseInt(b.version, 10);
    return diff !== 0 ? diff : a.filename.localeCompare(b.filename);
  });
  return migrations;
}

function log(options: RunMigrationsOptions, message: string, details?: Record<string, unknown>): void {
  const { logger } = options;
  if (!logger) return;
  if (typeof logger === "function") logger(message);
  else logger.info(message, details);
}

/**
 * Applies all pending SQL migrations in version order.
 *
 * - Takes a session-level Postgres advisory lock so concurrent boots serialize.
 * - Creates the ledger table (`sg_schema_migrations`) when missing.
 * - Runs each pending migration in its own transaction together with its ledger
 *   insert, rolling back the transaction (and releasing the claim) on failure.
 * - Verifies checksums of already-applied migrations so edited history is caught.
 * - Existing databases that already have the `sg_*` tables adopt the ledger:
 *   `0001_init.sql` is idempotent (`IF NOT EXISTS`) and is recorded as applied.
 */
export async function runMigrations(
  pool: Pick<Pool, "connect">,
  options: RunMigrationsOptions = {},
): Promise<MigrationRunResult> {
  const migrations = discoverMigrations(options.migrationsDir ?? defaultMigrationsDir());
  const client = await pool.connect();
  const applied: string[] = [];
  const skipped: string[] = [];
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_ADVISORY_LOCK_KEY]);
    try {
      await client.query(
        `CREATE TABLE IF NOT EXISTS ${MIGRATION_LEDGER_TABLE} (
           version TEXT PRIMARY KEY,
           name TEXT NOT NULL,
           checksum TEXT NOT NULL,
           applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
         )`,
      );
      const ledger = await client.query<{ version: string; checksum: string }>(
        `SELECT version, checksum FROM ${MIGRATION_LEDGER_TABLE} ORDER BY version ASC`,
      );
      const recorded = new Map(ledger.rows.map((row) => [row.version, row.checksum]));
      for (const migration of migrations) {
        const appliedChecksum = recorded.get(migration.version);
        if (appliedChecksum !== undefined) {
          if (appliedChecksum !== migration.checksum) {
            throw new Error(
              `Migration ${migration.filename} was modified after it was applied (checksum mismatch). ` +
                "Create a new migration instead of editing an applied one.",
            );
          }
          skipped.push(migration.filename);
          continue;
        }
        await client.query("BEGIN");
        try {
          await client.query(migration.sql);
          await client.query(
            `INSERT INTO ${MIGRATION_LEDGER_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`,
            [migration.version, migration.name, migration.checksum],
          );
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        }
        applied.push(migration.filename);
        log(options, `Applied migration ${migration.filename}`, { version: migration.version, name: migration.name });
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_ADVISORY_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
  return { applied, skipped, migrations };
}
