import type { NextRequest } from "next/server";
import { ok, withApi, withNoStore } from "@/lib/http";
import { requireUser } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import { resendVerificationEmail } from "@/lib/services/auth-service";

export const runtime = "nodejs";

const GENERIC_MESSAGE =
  "If your email is not verified yet, we have sent a new verification link. Check your inbox.";

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async ({ ip }) => {
      const user = await requireUser();
      await enforceRateLimit({
        key: `auth:verify-resend:user:${user.id}`,
        limit: 3,
        windowMs: 15 * 60_000,
      });
      await resendVerificationEmail({ userId: user.id, ip });
      return withNoStore(ok({ ok: true, message: GENERIC_MESSAGE }));
    },
    {
      route: "/api/auth/verify-email/resend",
      rateLimit: { limit: 10, windowMs: 15 * 60_000, keyPrefix: "auth:verify-resend" },
    },
  );
}
