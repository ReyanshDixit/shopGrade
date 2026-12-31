import type { NextRequest } from "next/server";
import {
  created,
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { addressCreateSchema } from "@/lib/validation/auth";
import { requireUser } from "@/lib/auth/session";
import { createAddress, listAddresses } from "@/lib/services/account-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      const addresses = await listAddresses(user.id);
      return withNoStore(ok({ addresses }));
    },
    {
      route: "/api/account/addresses",
      rateLimit: { limit: 120, windowMs: 60_000, keyPrefix: "api:account:addresses" },
    },
  );
}

export async function POST(request: NextRequest) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      const body = parseWithSchema(addressCreateSchema, await parseJsonBody(request));
      const address = await createAddress(user.id, body);
      return withNoStore(created({ address }));
    },
    {
      route: "/api/account/addresses",
      rateLimit: { limit: 30, windowMs: 60_000, keyPrefix: "api:account:addresses" },
    },
  );
}
