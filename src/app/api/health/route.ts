import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isMeiliConfigured, isRedisConfigured } from "@/lib/env";
import { checkRedis } from "@/lib/redis";
import { checkMeiliHealth } from "@/lib/search/meili";
import { metrics } from "@/lib/metrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const checks: { database: boolean; redis: boolean | null; search: boolean | null } = {
    database: false,
    redis: null,
    search: null,
  };
  try {
    await db().$queryRaw`SELECT 1`;
    checks.database = true;
  } catch {
    checks.database = false;
  }
  if (isRedisConfigured()) {
    checks.redis = await checkRedis();
  }
  if (isMeiliConfigured()) {
    checks.search = await checkMeiliHealth();
  }
  metrics.dbUp.set({ dependency: "postgres" }, checks.database ? 1 : 0);
  if (checks.redis !== null) metrics.dbUp.set({ dependency: "redis" }, checks.redis ? 1 : 0);
  if (checks.search !== null) metrics.dbUp.set({ dependency: "meilisearch" }, checks.search ? 1 : 0);

  const ready = checks.database;
  return NextResponse.json(
    {
      status: ready ? "ok" : "degraded",
      checks,
      timestamp: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
