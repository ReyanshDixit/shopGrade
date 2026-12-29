import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { adminProductUpdateSchema } from "@/lib/validation/schemas";
import {
  updateAdminProduct,
} from "@/lib/services/admin-product-service";
import { getAdminProduct } from "@/lib/services/product-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async () => {
      const actor = await requireRole(["ADMIN", "SELLER"]);
      const { id } = await context.params;
      const product = await getAdminProduct(
        id,
        actor.role === "SELLER" ? actor.id : undefined,
      );
      return withNoStore(ok({ product }));
    },
    { route: "/api/admin/products/:id" },
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const actor = await requireRole(["ADMIN", "SELLER"]);
      const { id } = await context.params;
      const input = parseWithSchema(adminProductUpdateSchema, await parseJsonBody(request));
      const product = await updateAdminProduct(
        { id: actor.id, role: actor.role, ip },
        id,
        input,
      );
      log.info({ actorId: actor.id, productId: id }, "admin product updated");
      return withNoStore(ok({ product }));
    },
    {
      route: "/api/admin/products/:id",
      rateLimit: { limit: 90, windowMs: 60_000, keyPrefix: "api:admin:products:update" },
    },
  );
}
