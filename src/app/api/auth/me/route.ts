import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { requireUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      return withNoStore(ok({ user }));
    },
    { route: "/api/auth/me" },
  );
}
