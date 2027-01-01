import type { NextRequest } from "next/server";
import { getSessionUser, requireUser } from "@/lib/auth/session";
import { badRequest } from "@/lib/errors";
import { withApi } from "@/lib/http";
import { getOrderForUser } from "@/lib/services/order-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TERMINAL = new Set(["DELIVERED", "CANCELLED", "REFUNDED", "DEMO_PLACED"]);
const POLL_MS = 3000;
const MAX_MS = 5 * 60 * 1000;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const response = await withApi(request, async () => {
    const user = await requireUser();
    const { id } = await params;
    if (!id || id.length > 100) throw badRequest("Invalid order identifier");
    const first = await getOrderForUser(user.id, id);
    const encoder = new TextEncoder();
    let lastStatus = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dispose: (() => void) | undefined;
    const started = Date.now();

    const stream = new ReadableStream({
      start(controller) {
        let closed = false;
        const close = (cancelled = false) => {
          if (closed) return;
          closed = true;
          if (timer) clearTimeout(timer);
          request.signal.removeEventListener("abort", abort);
          if (!cancelled) controller.close();
        };
        const abort = () => close();
        dispose = () => close(true);
        const send = (order: Awaited<ReturnType<typeof getOrderForUser>>) => {
          if (closed) return;
          controller.enqueue(encoder.encode(`event: order\ndata: ${JSON.stringify({
            id: order.id, orderNumber: order.orderNumber, status: order.status,
            shippingMinor: order.shippingMinor, totalMinor: order.totalMinor,
            currency: order.currency, events: order.events,
            demoDeliveryWindow: order.demoDeliveryWindow,
          })}\n\n`));
          lastStatus = order.status;
        };
        const poll = async () => {
          if (closed) return;
          try {
            if (Date.now() - started >= MAX_MS) {
              controller.enqueue(encoder.encode("event: timeout\ndata: {}\n\n"));
              close();
              return;
            }
            const currentUser = await getSessionUser();
            if (closed) return;
            if (currentUser?.id !== user.id) { close(); return; }
            const order = await getOrderForUser(user.id, id);
            if (closed) return;
            if (order.status !== lastStatus) send(order);
            else controller.enqueue(encoder.encode(": heartbeat\n\n"));
            if (TERMINAL.has(order.status)) { close(); return; }
            timer = setTimeout(() => void poll(), POLL_MS);
          } catch {
            close();
          }
        };
        if (request.signal.aborted) { close(); return; }
        send(first);
        if (TERMINAL.has(first.status)) { close(); return; }
        request.signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(() => void poll(), POLL_MS);
      },
      cancel() { dispose?.(); },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }, {
    route: "/api/orders/:id/stream",
    rateLimit: { limit: 30, windowMs: 60_000, keyPrefix: "api:orders:stream" },
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
