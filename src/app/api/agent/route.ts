import type { NextRequest } from "next/server";
import { getCartToken, getSessionUser } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/types";
import { ok, parseJsonBody, parseWithSchema, withApi, withNoStore } from "@/lib/http";
import { getCartDto } from "@/lib/services/cart-service";
import { agentRequestSchema } from "@/lib/validation/agent";
import { runGradeAgent } from "@/lib/ai/grade/agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ log }) => {
      const body = parseWithSchema(agentRequestSchema, await parseJsonBody(request));

      let user: SessionUser | null = null;
      try {
        user = await getSessionUser();
      } catch (error) {
        log.warn(
          { err: error instanceof Error ? error.message : String(error) },
          "Grade could not resolve session; continuing as guest",
        );
      }

      let cart: {
        itemCount: number;
        subtotalMinor: number;
        totalMinor: number;
        currency: string;
        freeShippingRemainingMinor?: number;
      } | null = null;
      try {
        const guestToken = user ? null : await getCartToken();
        if (user || guestToken) {
          const cartDto = await getCartDto({ userId: user?.id ?? null, guestToken });
          cart = {
            itemCount: cartDto.itemCount,
            subtotalMinor: cartDto.subtotalMinor,
            totalMinor: cartDto.totalMinor,
            currency: cartDto.currency,
            freeShippingRemainingMinor: cartDto.freeShippingRemainingMinor,
          };
        }
      } catch (error) {
        log.warn(
          { err: error instanceof Error ? error.message : String(error) },
          "Grade could not resolve bag summary",
        );
      }

      const result = await runGradeAgent({
        message: body.message,
        conversationId: body.conversationId,
        history: body.history,
        user,
        cart,
      });

      return withNoStore(ok(result));
    },
    {
      route: "/api/agent",
      rateLimit: { keyPrefix: "agent", limit: 20, windowMs: 60_000 },
    },
  );
}
