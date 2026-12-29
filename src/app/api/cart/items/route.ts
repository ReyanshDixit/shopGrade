import type { NextRequest } from "next/server";
import {
  created,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { resolveCartIdentity } from "@/lib/api/cart-identity";
import { addCartItem } from "@/lib/services/cart-service";
import { cartItemAddSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const identity = await resolveCartIdentity();
      const body = parseWithSchema(cartItemAddSchema, await parseJsonBody(request));
      const cart = await addCartItem(identity, body.variantId, body.quantity);
      return withNoStore(created({ cart }));
    },
    {
      route: "/api/cart/items",
      rateLimit: { limit: 90, windowMs: 60_000, keyPrefix: "api:cart:add" },
    },
  );
}
