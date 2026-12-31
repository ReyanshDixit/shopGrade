import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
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
import {
  VISITOR_COOKIE,
  VISITOR_COOKIE_MAX_AGE_SECONDS,
  principalForUser,
  principalForVisitor,
  resolveConversation,
} from "@/lib/ai/grade/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

      // Same signed, principal-bound conversation protocol as /api/agent so a
      // caller can never resume another user's or visitor's session here.
      const cookieStore = await cookies();
      const existingVisitor = cookieStore.get(VISITOR_COOKIE)?.value;
      const visitorId = existingVisitor && UUID_RE.test(existingVisitor) ? existingVisitor : randomUUID();
      const sessionPrincipals = [
        ...(user ? [principalForUser(user.id)] : []),
        principalForVisitor(visitorId),
      ];
      const conversation = resolveConversation({
        conversationId: body.conversationId,
        principals: sessionPrincipals,
      });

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
        conversationId: conversation.conversationId,
        history: body.history,
        user,
        cart,
      });

      const response = withNoStore(ok({ ...result, conversationId: conversation.conversationId }));
      if (existingVisitor !== visitorId) {
        response.cookies.set(VISITOR_COOKIE, visitorId, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: VISITOR_COOKIE_MAX_AGE_SECONDS,
        });
      }
      return response;
    },
    {
      route: "/api/assistant",
      rateLimit: { keyPrefix: "assistant", limit: 30, windowMs: 60_000 },
    },
  );
}
