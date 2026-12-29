import type { NextRequest } from "next/server";
import {
  created,
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import {
  adminProductCreateSchema,
  adminProductListSchema,
} from "@/lib/validation/schemas";
import {
  createAdminProduct,
  listAdminProducts,
} from "@/lib/services/admin-product-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const actor = await requireRole(["ADMIN", "SELLER"]);
      const raw = Object.fromEntries(new URL(request.url).searchParams.entries());
      const query = parseWithSchema(adminProductListSchema, raw);
      const result = await listAdminProducts(
        { id: actor.id, role: actor.role },
        query,
      );
      return withNoStore(ok(result));
    },
    {
      route: "/api/admin/products",
      rateLimit: { limit: 120, windowMs: 60_000, keyPrefix: "api:admin:products" },
    },
  );
}

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const actor = await requireRole(["ADMIN", "SELLER"]);
      const input = parseWithSchema(adminProductCreateSchema, await parseJsonBody(request));
      const product = await createAdminProduct(
        { id: actor.id, role: actor.role, ip },
        input,
      );
      log.info({ actorId: actor.id, productId: product.id }, "admin product created");
      return withNoStore(created({ product }));
    },
    {
      route: "/api/admin/products",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "api:admin:products:write" },
    },
  );
}
