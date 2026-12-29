import type { NextRequest } from "next/server";
import { notFound } from "@/lib/errors";
import { ok, withApi } from "@/lib/http";
import { getProductBySlug } from "@/lib/services/product-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  return withApi(
    request,
    async () => {
      const { slug } = await context.params;
      const product = await getProductBySlug(slug);
      if (!product) throw notFound("Product not found");
      return ok({ product }, {
        headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" },
      });
    },
    { route: "/api/products/:slug" },
  );
}
