import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseWithSchema, withApi, withNoStore } from "@/lib/http";
import { requireRole } from "@/lib/auth/session";
import { listOrdersForAdmin } from "@/lib/services/order-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z
    .enum([
      "PENDING",
      "PAYMENT_PENDING",
      "PAID",
      "PROCESSING",
      "SHIPPED",
      "DELIVERED",
      "CANCELLED",
      "REFUNDED",
    ])
    .optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      await requireRole(["ADMIN"]);
      const raw = Object.fromEntries(new URL(request.url).searchParams.entries());
      const query = parseWithSchema(querySchema, raw);
      const result = await listOrdersForAdmin(query);
      return withNoStore(ok(result));
    },
    {
      route: "/api/admin/orders",
      rateLimit: { limit: 120, windowMs: 60_000, keyPrefix: "api:admin:orders" },
    },
  );
}
