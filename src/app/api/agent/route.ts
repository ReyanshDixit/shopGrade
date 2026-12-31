import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { getCartToken, getSessionUser } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/types";
import { ok, parseJsonBody, parseWithSchema, withApi, withNoStore } from "@/lib/http";
import { getCartDto } from "@/lib/services/cart-service";
import { agentRequestSchema } from "@/lib/validation/agent";
import { runGradeAgent } from "@/lib/ai/grade/agent";
import {
  VISITOR_COOKIE,
  VISITOR_COOKIE_MAX_AGE_SECONDS,
  principalForUser,
  principalForVisitor,
} from "@/lib/ai/grade/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

      // Stable, HttpOnly visitor identity for guests. Together with the signed
      // conversation token this prevents one visitor from resuming another's
      // conversation, and lets a guest thread carry over after sign-in on the
      // same browser only.
      const cookieStore = await cookies();
      const existingVisitor = cookieStore.get(VISITOR_COOKIE)?.value;
      const visitorId = existingVisitor && UUID_RE.test(existingVisitor) ? existingVisitor : randomUUID();
      const sessionPrincipals = [
        ...(user ? [principalForUser(user.id)] : []),
        principalForVisitor(visitorId),
      ];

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
        sessionPrincipals,
      });

      const response = withNoStore(ok(result));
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
      route: "/api/agent",
      rateLimit: { keyPrefix: "agent", limit: 20, windowMs: 60_000 },
    },
  );
}
