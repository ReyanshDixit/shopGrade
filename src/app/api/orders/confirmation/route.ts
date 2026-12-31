import type { NextRequest } from "next/server";
import { badRequest } from "@/lib/errors";
import { ok, withApi, withNoStore } from "@/lib/http";
import { getSessionUser } from "@/lib/auth/session";
import { getOrderConfirmation } from "@/lib/services/order-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const { searchParams } = new URL(request.url);
      const orderId = searchParams.get("orderId")?.trim() ?? "";
      const access = searchParams.get("access")?.trim() ?? "";
      if (!orderId || orderId.length > 100) {
        throw badRequest("A valid orderId query parameter is required");
      }
      if (access.length > 256) {
        throw badRequest("Invalid access token");
      }
      const user = await getSessionUser();
      const order = await getOrderConfirmation({
        orderId,
        access: access || null,
        userId: user?.id ?? null,
      });
      return withNoStore(ok({ order }));
    },
    {
      route: "/api/orders/confirmation",
      rateLimit: {
        limit: 60,
        windowMs: 60_000,
        keyPrefix: "api:orders:confirmation",
      },
    },
  );
}
