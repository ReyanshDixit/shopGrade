import { beforeEach, expect, it, vi } from "vitest";
import { loginWithOAuth } from "@/lib/services/auth-service";

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: () => ({ user: { findFirst } }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

it("does not link or create an account from an unverified OAuth email", async () => {
  await expect(
    loginWithOAuth({
      profile: {
        provider: "google",
        providerAccountId: "google-user",
        email: "customer@example.com",
        name: "Customer",
        emailVerified: false,
      },
    }),
  ).rejects.toMatchObject({ status: 401 });
  expect(findFirst).not.toHaveBeenCalled();
});
