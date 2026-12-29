import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { typeaheadProducts } from "@/lib/services/search-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 120);
      const results = await typeaheadProducts(q, 5);
      return withNoStore(ok({ results }));
    },
    {
      route: "/api/search/products",
      rateLimit: { limit: 90, windowMs: 60_000, keyPrefix: "api:search" },
    },
  );
}
