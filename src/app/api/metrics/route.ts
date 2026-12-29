import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { metricsRegistry } from "@/lib/metrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function tokensMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export async function GET(request: NextRequest) {
  const env = getEnv();
  if (env.METRICS_TOKEN) {
    if (!tokensMatch(request.headers.get("authorization"), `Bearer ${env.METRICS_TOKEN}`)) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  } else if (env.NODE_ENV === "production") {
    return new NextResponse("Not found", { status: 404 });
  }
  const body = await metricsRegistry.metrics();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": metricsRegistry.contentType,
      "Cache-Control": "no-store",
    },
  });
}
