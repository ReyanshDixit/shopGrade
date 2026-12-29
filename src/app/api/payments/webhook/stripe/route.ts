import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ok, withApi } from "@/lib/http";
import { badRequest } from "@/lib/errors";
import { verifyStripeWebhook } from "@/lib/payments/stripe";
import { handleStripeEvent } from "@/lib/services/webhook-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ log }) => {
      const rawBody = await request.text();
      if (rawBody.length > 2_000_000) {
        throw badRequest("Webhook payload is too large");
      }
      const signature = request.headers.get("stripe-signature");
      const event = verifyStripeWebhook(rawBody, signature);
      try {
        const outcome = await handleStripeEvent(event);
        return ok({
          received: true,
          duplicate: outcome.duplicate,
          result: outcome.result,
        });
      } catch (error) {
        log.error(
          {
            eventId: event.id,
            type: event.type,
            err: error instanceof Error ? error.message : String(error),
          },
          "stripe webhook processing failed",
        );
        return NextResponse.json(
          { error: { code: "WEBHOOK_PROCESSING_FAILED", message: "Webhook processing failed" } },
          { status: 500 },
        );
      }
    },
    { route: "/api/payments/webhook/stripe", skipCsrf: true },
  );
}
