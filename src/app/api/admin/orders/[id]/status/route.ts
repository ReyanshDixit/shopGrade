import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { orderStatusUpdateSchema } from "@/lib/validation/schemas";
import { updateFulfillmentStatus } from "@/lib/services/order-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const actor = await requireRole(["ADMIN"]);
      const { id } = await context.params;
      const body = parseWithSchema(orderStatusUpdateSchema, await parseJsonBody(request));
      const order = await updateFulfillmentStatus(id, body.status, {
        id: actor.id,
        role: actor.role,
        ip,
      });
      log.info({ actorId: actor.id, orderId: id, status: body.status }, "order status updated");
      return withNoStore(ok({ order }));
    },
    {
      route: "/api/admin/orders/:id/status",
      rateLimit: { limit: 90, windowMs: 60_000, keyPrefix: "api:admin:orders:status" },
    },
  );
}
