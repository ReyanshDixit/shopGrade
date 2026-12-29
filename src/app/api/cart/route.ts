import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { resolveCartIdentity } from "@/lib/api/cart-identity";
import { getCartDto } from "@/lib/services/cart-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const identity = await resolveCartIdentity();
      return withNoStore(ok({ cart: await getCartDto(identity) }));
    },
    { route: "/api/cart" },
  );
}
