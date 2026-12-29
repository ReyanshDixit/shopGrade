import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { requireUser } from "@/lib/auth/session";
import { listOrdersForUser } from "@/lib/services/order-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      const orders = await listOrdersForUser(user.id);
      return withNoStore(ok({ orders }));
    },
    {
      route: "/api/orders",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "api:orders" },
    },
  );
}
