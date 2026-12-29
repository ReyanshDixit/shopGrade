import type { NextRequest } from "next/server";
import {
  created,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { requireUser } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import { checkoutSchema } from "@/lib/validation/schemas";
import { checkout } from "@/lib/services/checkout-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const user = await requireUser();
      await enforceRateLimit({
        key: `checkout:${user.id}`,
        limit: 10,
        windowMs: 60_000,
      });
      const payload = parseWithSchema(checkoutSchema, await parseJsonBody(request));
      const result = await checkout({
        user,
        idempotencyKey: request.headers.get("idempotency-key"),
        payload,
      });
      log.info(
        { userId: user.id, orderId: result.orderId, orderNumber: result.orderNumber, ip },
        "checkout session created",
      );
      return withNoStore(created(result));
    },
    { route: "/api/checkout" },
  );
}
