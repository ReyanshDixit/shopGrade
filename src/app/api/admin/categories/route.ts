import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { getCategoryOptions } from "@/lib/services/product-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      await requireRole(["ADMIN", "SELLER"]);
      const categories = await getCategoryOptions();
      return withNoStore(ok({ categories }));
    },
    { route: "/api/admin/categories" },
  );
}
