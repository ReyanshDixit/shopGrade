import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ok, withApi } from "@/lib/http";
import { ApiError, badRequest } from "@/lib/errors";
import { handleRazorpayEvent } from "@/lib/payments/razorpay";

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
      const signature = request.headers.get("x-razorpay-signature");
      const eventId = request.headers.get("x-razorpay-event-id");
      try {
        const outcome = await handleRazorpayEvent(rawBody, { signature, eventId });
        return ok({
          received: true,
          duplicate: outcome.duplicate,
          result: outcome.result,
        });
      } catch (error) {
        if (error instanceof ApiError) throw error;
        log.error(
          {
            eventId,
            err: error instanceof Error ? error.message : String(error),
          },
          "razorpay webhook processing failed",
        );
        return NextResponse.json(
          { error: { code: "WEBHOOK_PROCESSING_FAILED", message: "Webhook processing failed" } },
          { status: 500 },
        );
      }
    },
    { route: "/api/payments/webhook/razorpay", skipCsrf: true },
  );
}
