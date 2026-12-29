import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { presignImageSchema } from "@/lib/validation/schemas";
import { getAdminProduct } from "@/lib/services/product-service";
import { presignProductImageUpload } from "@/lib/storage/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async () => {
      const actor = await requireRole(["ADMIN", "SELLER"]);
      const { id } = await context.params;
      await getAdminProduct(id, actor.role === "SELLER" ? actor.id : undefined);
      const body = parseWithSchema(presignImageSchema, await parseJsonBody(request));
      const upload = await presignProductImageUpload({
        productId: id,
        contentType: body.contentType,
        size: body.size,
      });
      return withNoStore(ok(upload));
    },
    {
      route: "/api/admin/products/:id/images/presign",
      rateLimit: { limit: 30, windowMs: 60_000, keyPrefix: "api:admin:images:presign" },
    },
  );
}
