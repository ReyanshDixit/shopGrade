import type { NextRequest } from "next/server";
import {
  created,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { getSessionUser } from "@/lib/auth/session";
import { resolveCartIdentity } from "@/lib/api/cart-identity";
import { sha256Hex } from "@/lib/crypto";
import { enforceRateLimit } from "@/lib/rate-limit";
import { checkoutSchema } from "@/lib/validation/schemas";
import { checkout } from "@/lib/services/checkout-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip, log }) => {
      const user = await getSessionUser();
      const identity = await resolveCartIdentity();
      const rateLimitKey = user
        ? `checkout:${user.id}`
        : `checkout:guest:${sha256Hex(identity.guestToken ?? ip)}`;
      await enforceRateLimit({
        key: rateLimitKey,
        limit: 10,
        windowMs: 60_000,
      });
      const payload = parseWithSchema(checkoutSchema, await parseJsonBody(request));
      const result = await checkout({
        user: user ? { id: user.id, email: user.email } : null,
        identity,
        idempotencyKey: request.headers.get("idempotency-key"),
        payload,
      });
      log.info(
        {
          userId: user?.id ?? null,
          guest: !user,
          orderId: result.orderId,
          orderNumber: result.orderNumber,
          paymentMethod: result.paymentMethod,
          ip,
        },
        "checkout completed",
      );
      return withNoStore(created(result));
    },
    { route: "/api/checkout" },
  );
}
