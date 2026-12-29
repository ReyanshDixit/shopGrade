import type { NextRequest } from "next/server";
import {
  created,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { finalizeImageSchema } from "@/lib/validation/schemas";
import { registerProductImage } from "@/lib/services/admin-product-service";
import { enqueue, QUEUE_NAMES } from "@/lib/queue/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const actor = await requireRole(["ADMIN", "SELLER"]);
      const { id } = await context.params;
      const body = parseWithSchema(finalizeImageSchema, await parseJsonBody(request));
      const image = await registerProductImage(
        { id: actor.id, role: actor.role, ip },
        id,
        body,
      );
      const jobId = await enqueue(QUEUE_NAMES.imageProcessing, "process", {
        imageId: image.imageId,
        sourceKey: image.key,
      });
      log.info(
        { actorId: actor.id, productId: id, imageId: image.imageId, queued: Boolean(jobId) },
        "product image registered",
      );
      return withNoStore(
        created({
          imageId: image.imageId,
          status: "PENDING",
          queued: Boolean(jobId),
        }),
      );
    },
    {
      route: "/api/admin/products/:id/images/finalize",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "api:admin:images:finalize" },
    },
  );
}
