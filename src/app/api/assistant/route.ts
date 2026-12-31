import type { NextRequest } from "next/server";
import { getCartToken, getSessionUser } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/types";
import { ok, parseJsonBody, parseWithSchema, withApi, withNoStore } from "@/lib/http";
import { getCartDto } from "@/lib/services/cart-service";
import { assistantRequestSchema } from "@/lib/validation/assistant";
import {
  runAssistant,
  type AssistantCartSummary,
} from "@/lib/ai/assistant-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ log }) => {
      const body = parseWithSchema(assistantRequestSchema, await parseJsonBody(request));

      let user: SessionUser | null = null;
      try {
        user = await getSessionUser();
      } catch (error) {
        log.warn(
          { err: error instanceof Error ? error.message : String(error) },
          "assistant could not resolve session; continuing as guest",
        );
      }

      let cart: AssistantCartSummary | null = null;
      try {
        const guestToken = user ? null : await getCartToken();
        if (user || guestToken) {
          const cartDto = await getCartDto({
            userId: user?.id ?? null,
            guestToken,
          });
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
          "assistant could not resolve bag summary",
        );
      }

      const result = await runAssistant({
        message: body.message,
        conversationId: body.conversationId,
        history: body.history,
        user,
        cart,
      });

      return withNoStore(ok(result));
    },
    {
      route: "/api/assistant",
      rateLimit: { keyPrefix: "assistant", limit: 30, windowMs: 60_000 },
    },
  );
}
