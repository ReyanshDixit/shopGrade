import { getCartToken, getSessionUser, setCartCookie } from "@/lib/auth/session";
import { generateOpaqueToken } from "@/lib/crypto";
import type { CartIdentity } from "@/lib/services/cart-service";

export async function resolveCartIdentity(): Promise<CartIdentity> {
  const user = await getSessionUser();
  if (user) return { userId: user.id, guestToken: null };
  let token = await getCartToken();
  if (!token) {
    token = generateOpaqueToken(32);
    await setCartCookie(token);
  }
  return { userId: null, guestToken: token };
}

export async function getExistingCartIdentity(): Promise<CartIdentity> {
  const user = await getSessionUser();
  const token = await getCartToken();
  return { userId: user?.id ?? null, guestToken: user ? null : token };
}
