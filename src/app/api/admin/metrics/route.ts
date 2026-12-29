import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { getAdminMetrics } from "@/lib/services/admin-metrics-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      await requireRole(["ADMIN"]);
      const metrics = await getAdminMetrics();
      return withNoStore(ok({ metrics }));
    },
    {
      route: "/api/admin/metrics",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "api:admin:metrics" },
    },
  );
}
