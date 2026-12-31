import type { NextRequest } from "next/server";
import {
  ok,
  parseJsonBody,
  parseWithSchema,
  withApi,
  withNoStore,
} from "@/lib/http";
import { badRequest } from "@/lib/errors";
import { addressUpdateSchema } from "@/lib/validation/auth";
import { requireUser } from "@/lib/auth/session";
import { deleteAddress, updateAddress } from "@/lib/services/account-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function assertAddressId(id: string): string {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
    throw badRequest("Invalid address id");
  }
  return id;
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      const { id } = await context.params;
      const body = parseWithSchema(addressUpdateSchema, await parseJsonBody(request));
      const address = await updateAddress(user.id, assertAddressId(id), body);
      return withNoStore(ok({ address }));
    },
    {
      route: "/api/account/addresses/:id",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "api:account:addresses:update" },
    },
  );
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApi(
    request,
    async () => {
      const user = await requireUser();
      const { id } = await context.params;
      const result = await deleteAddress(user.id, assertAddressId(id));
      return withNoStore(ok(result));
    },
    {
      route: "/api/account/addresses/:id",
      rateLimit: { limit: 60, windowMs: 60_000, keyPrefix: "api:account:addresses:delete" },
    },
  );
}
