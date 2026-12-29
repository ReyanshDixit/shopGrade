import type { NextRequest } from "next/server";
import { ok, parseWithSchema, withApi } from "@/lib/http";
import { productSearchSchema } from "@/lib/validation/schemas";
import { searchProducts } from "@/lib/services/search-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const url = new URL(request.url);
      const raw = Object.fromEntries(url.searchParams.entries());
      const input = parseWithSchema(productSearchSchema, raw);
      const result = await searchProducts(input);
      return ok(result, {
        headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30" },
      });
    },
    {
      route: "/api/products",
      rateLimit: { limit: 120, windowMs: 60_000, keyPrefix: "api:products" },
    },
  );
}
