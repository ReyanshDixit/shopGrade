import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { badRequest } from "@/lib/errors";
import { getExistingCartIdentity } from "@/lib/api/cart-identity";
import { removeCartItem, updateCartItem } from "@/lib/services/cart-service";
import { cartItemUpdateSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function assertItemId(itemId: string): string {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(itemId)) {
    throw badRequest("Invalid cart item id");
  }
  return itemId;
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ itemId: string }> },
) {
  return withApi(
    request,
    async () => {
      const { itemId } = await context.params;
      const identity = await getExistingCartIdentity();
      if (!identity.userId && !identity.guestToken) {
        throw badRequest("Cart session not found");
      }
      const body = parseWithSchema(cartItemUpdateSchema, await parseJsonBody(request));
      const cart = await updateCartItem(identity, assertItemId(itemId), body.quantity);
      return withNoStore(ok({ cart }));
    },
    {
      route: "/api/cart/items/:itemId",
      rateLimit: { limit: 120, windowMs: 60_000, keyPrefix: "api:cart:update" },
    },
  );
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ itemId: string }> },
) {
  return withApi(
    request,
    async () => {
      const { itemId } = await context.params;
      const identity = await getExistingCartIdentity();
      if (!identity.userId && !identity.guestToken) {
        throw badRequest("Cart session not found");
      }
      const cart = await removeCartItem(identity, assertItemId(itemId));
      return withNoStore(ok({ cart }));
    },
    {
      route: "/api/cart/items/:itemId",
      rateLimit: { limit: 120, windowMs: 60_000, keyPrefix: "api:cart:remove" },
    },
  );
}
