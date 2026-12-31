import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { requireUser } from "@/lib/auth/session";
import { getAccountProfile } from "@/lib/services/account-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      const profile = await getAccountProfile(user.id);
      return withNoStore(ok({ user: profile ?? user }));
    },
    { route: "/api/auth/me" },
  );
}
