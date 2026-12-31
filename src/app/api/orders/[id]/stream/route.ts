import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { getOrderForUser } from "@/lib/services/order-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TERMINAL = new Set(["DELIVERED", "CANCELLED", "REFUNDED"]);
const POLL_MS = 3000;
const MAX_MS = 5 * 60 * 1000;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const first = await getOrderForUser(user.id, id);

  const encoder = new TextEncoder();
  let lastStatus = "";
  let timer: ReturnType<typeof setInterval> | undefined;
  const started = Date.now();

  const stream = new ReadableStream({
    start(controller) {
      const send = (order: Awaited<ReturnType<typeof getOrderForUser>>) => {
        controller.enqueue(encoder.encode(`event: order\ndata: ${JSON.stringify({
          id: order.id, orderNumber: order.orderNumber, status: order.status,
          shippingMinor: order.shippingMinor, totalMinor: order.totalMinor,
          currency: order.currency, events: order.events,
        })}\n\n`));
        lastStatus = order.status;
      };
      send(first);
      if (TERMINAL.has(first.status)) { controller.close(); return; }
      timer = setInterval(async () => {
        try {
          if (Date.now() - started > MAX_MS) {
            controller.enqueue(encoder.encode("event: timeout\ndata: {}\n\n"));
            clearInterval(timer); controller.close(); return;
          }
          const order = await getOrderForUser(user.id, id);
          if (order.status !== lastStatus) send(order);
          else controller.enqueue(encoder.encode(": heartbeat\n\n"));
          if (TERMINAL.has(order.status)) { clearInterval(timer); controller.close(); }
        } catch {
          clearInterval(timer);
          try { controller.close(); } catch { /* already closed */ }
        }
      }, POLL_MS);
      request.signal.addEventListener("abort", () => {
        if (timer) clearInterval(timer);
        try { controller.close(); } catch { /* already closed */ }
      });
    },
    cancel() { if (timer) clearInterval(timer); },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    },
  });
}
