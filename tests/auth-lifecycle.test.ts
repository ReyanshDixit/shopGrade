import { beforeEach, describe, expect, it, vi } from "vitest";
import { getEnv } from "@/lib/env";
import { sha256Hex } from "@/lib/crypto";
import {
  changePassword,
  deleteAccount,
  registerUser,
  requestPasswordReset,
  resendVerificationEmail,
  resetPassword,
  verifyEmail,
} from "@/lib/services/auth-service";
import {
  createAddress,
  deleteAddress,
  listAddresses,
  updateAddress,
} from "@/lib/services/account-service";
import {
  addressCreateSchema,
  addressUpdateSchema,
  changePasswordSchema,
  deleteAccountSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "@/lib/validation/auth";

const { dbMock, txMock, sendEmail, writeAuditLog } = vi.hoisted(() => {
  const txMock = {
    verificationToken: {
      updateMany: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
    },
    user: { update: vi.fn(), delete: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    address: {
      count: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  const dbMock = {
    $transaction: vi.fn(),
    user: { findUnique: vi.fn(), create: vi.fn() },
    refreshToken: { create: vi.fn() },
    address: {
      findMany: vi.fn(),
    },
  };
  return {
    dbMock,
    txMock,
    sendEmail: vi.fn(),
    writeAuditLog: vi.fn(),
  };
});

vi.mock("@/lib/db", () => ({ db: () => dbMock }));
vi.mock("@/lib/email/resend", () => ({ sendEmail }));
vi.mock("@/lib/services/audit-service", () => ({ writeAuditLog }));
vi.mock("@/lib/services/cart-service", () => ({ mergeGuestCart: vi.fn() }));
vi.mock("@/lib/auth/password", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/password")>();
  return {
    ...actual,
    hashPassword: vi.fn(async (password: string) => `argon2id:${password}`),
    verifyPassword: vi.fn(async (hash: string, password: string) => hash === `argon2id:${password}`),
  };
});

const OLD_PASSWORD = "ShopGrade#2026";
const NEW_PASSWORD = "FreshMeadow#2026";
const APP_URL = getEnv().APP_URL.replace(/\/+$/, "");

const PASSWORD_USER = {
  id: "user-1",
  email: "asha@example.com",
  name: "Asha Rao",
  role: "CUSTOMER" as const,
  isActive: true,
  passwordHash: `argon2id:${OLD_PASSWORD}`,
};

function extractTokenFromEmail(path: string): string {
  const message = sendEmail.mock.calls[0]?.[0] as { text: string; html: string };
  const match = new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`).exec(message.text);
  if (!match?.[1]) throw new Error(`No ${path} token found in sent email`);
  return match[1];
}

function addressRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "addr-1",
    userId: "user-1",
    label: "Home",
    fullName: "Asha Rao",
    phone: "+91 98765 43210",
    line1: "12 Meadow Lane",
    line2: null as string | null,
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    country: "IN",
    isDefault: true,
    createdAt: new Date("2026-01-02T03:04:05.000Z"),
    updatedAt: new Date("2026-01-03T03:04:05.000Z"),
    ...overrides,
  };
}

const addressInput = {
  fullName: "Asha Rao",
  phone: "+91 98765 43210",
  line1: "12 Meadow Lane",
  city: "Pune",
  state: "Maharashtra",
  postalCode: "411001",
  country: "IN",
};

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.$transaction.mockImplementation((arg: unknown) => {
    if (typeof arg === "function") {
      return (arg as (tx: typeof txMock) => unknown)(txMock);
    }
    return Promise.all(arg as Promise<unknown>[]);
  });
  txMock.verificationToken.updateMany.mockResolvedValue({ count: 0 });
  txMock.verificationToken.create.mockResolvedValue({ id: "vt-1" });
  txMock.user.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "user-1",
    role: "CUSTOMER",
    ...data,
  }));
  txMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });
  txMock.auditLog.create.mockResolvedValue({ id: "audit-1" });
  txMock.user.delete.mockResolvedValue({ id: "user-1" });
  txMock.address.updateMany.mockResolvedValue({ count: 0 });
  txMock.address.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) =>
      addressRow({
        id: "addr-new",
        createdAt: new Date("2026-02-01T00:00:00.000Z"),
        updatedAt: new Date("2026-02-01T00:00:00.000Z"),
        ...data,
      }),
  );
  txMock.address.update.mockImplementation(
    async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
      addressRow({ id: where.id, ...data }),
  );
  sendEmail.mockResolvedValue({ sent: true, id: "email-1" });
  writeAuditLog.mockResolvedValue(undefined);
});

describe("auth validation schemas", () => {
  it("normalizes forgot-password emails and rejects invalid addresses", () => {
    expect(forgotPasswordSchema.parse({ email: "  Asha@Example.COM " })).toEqual({
      email: "asha@example.com",
    });
    expect(forgotPasswordSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
  });

  it("enforces the password policy and token format for password resets", () => {
    const token = "a".repeat(43);
    expect(resetPasswordSchema.safeParse({ token, password: NEW_PASSWORD }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ token, password: "short1A" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token, password: "alllowercase123" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token, password: "ALLUPPERCASE123" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token, password: "NoDigitsHereAtAll" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: "too-short", password: NEW_PASSWORD }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: `${token}!`, password: NEW_PASSWORD }).success).toBe(false);
  });

  it("rejects reusing the current password on change and validates verify tokens", () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: OLD_PASSWORD,
        newPassword: OLD_PASSWORD,
      }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      }).success,
    ).toBe(true);
    expect(verifyEmailSchema.safeParse({ token: "a".repeat(43) }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ token: "" }).success).toBe(false);
  });

  it("validates address create and update payloads", () => {
    const parsed = addressCreateSchema.parse(addressInput);
    expect(parsed.country).toBe("IN");
    expect(parsed.isDefault).toBeUndefined();
    expect(addressCreateSchema.parse({ ...addressInput, label: "Work", isDefault: true })).toMatchObject({
      label: "Work",
      isDefault: true,
    });
    expect(addressCreateSchema.safeParse({ ...addressInput, phone: "abc" }).success).toBe(false);
    expect(addressCreateSchema.safeParse({ ...addressInput, country: "IND" }).success).toBe(false);
    expect(addressUpdateSchema.safeParse({}).success).toBe(false);
    expect(addressUpdateSchema.parse({ isDefault: true })).toEqual({ isDefault: true });
  });

  it("accepts optional confirmation fields for account deletion", () => {
    expect(deleteAccountSchema.parse({})).toEqual({});
    expect(deleteAccountSchema.parse({ confirm: "DELETE" })).toEqual({ confirm: "DELETE" });
    expect(deleteAccountSchema.parse({ password: "secret" })).toEqual({ password: "secret" });
  });
});

describe("password reset lifecycle", () => {
  it("returns a generic no-op for unknown or inactive accounts", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    await expect(requestPasswordReset({ email: "nobody@example.com" })).resolves.toEqual({
      requested: true,
    });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();

    dbMock.user.findUnique.mockResolvedValue({ ...PASSWORD_USER, isActive: false });
    await expect(requestPasswordReset({ email: PASSWORD_USER.email })).resolves.toEqual({
      requested: true,
    });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("stores only a hash of the reset token, invalidates older tokens and emails the link", async () => {
    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);
    const before = Date.now();

    await expect(
      requestPasswordReset({ email: PASSWORD_USER.email, ip: "203.0.113.5" }),
    ).resolves.toEqual({ requested: true });

    expect(txMock.verificationToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", type: "PASSWORD_RESET", consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(txMock.verificationToken.create).toHaveBeenCalledTimes(1);
    const created = txMock.verificationToken.create.mock.calls[0]?.[0] as {
      data: { userId: string; type: string; tokenHash: string; expiresAt: Date };
    };
    const rawToken = extractTokenFromEmail("reset-password");

    expect(created.data.userId).toBe("user-1");
    expect(created.data.type).toBe("PASSWORD_RESET");
    expect(created.data.tokenHash).toBe(sha256Hex(rawToken));
    expect(created.data.tokenHash).not.toBe(rawToken);
    expect(created.data.tokenHash).toHaveLength(64);

    const ttlMs = created.data.expiresAt.getTime() - before;
    expect(ttlMs).toBeGreaterThanOrEqual(30 * 60 * 1000 - 1_000);
    expect(ttlMs).toBeLessThanOrEqual(30 * 60 * 1000 + 5_000);

    const sent = sendEmail.mock.calls[0]?.[0] as { to: string; subject: string; text: string; html: string };
    expect(sent.to).toBe("asha@example.com");
    expect(sent.subject).toBe("Reset your ShopGrade password");
    expect(sent.text).toContain(`${APP_URL}/reset-password?token=${rawToken}`);
    expect(sent.html).toContain(`${APP_URL}/reset-password?token=${rawToken}`);
    expect(sent.text).toContain("30 minutes");
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "user-1",
        action: "auth.password_reset_requested",
        entityId: "user-1",
        ip: "203.0.113.5",
      }),
    );
  });

  it("still succeeds with a generic result when the email provider fails", async () => {
    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);
    sendEmail.mockRejectedValue(new Error("Resend unavailable"));

    await expect(requestPasswordReset({ email: PASSWORD_USER.email })).resolves.toEqual({
      requested: true,
    });
    expect(txMock.verificationToken.create).toHaveBeenCalledTimes(1);
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "auth.password_reset_requested" }),
    );
  });

  it("consumes a valid reset token, updates the hash and revokes every refresh token", async () => {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    txMock.verificationToken.findUnique.mockResolvedValue({
      id: "vt-reset",
      userId: "user-1",
      type: "PASSWORD_RESET",
      consumedAt: null,
      expiresAt,
      user: { id: "user-1", email: PASSWORD_USER.email, name: PASSWORD_USER.name, role: "CUSTOMER", isActive: true },
    });
    txMock.verificationToken.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 2 });

    await expect(
      resetPassword({ token: "raw-reset-token-value", newPassword: NEW_PASSWORD, ip: "203.0.113.9" }),
    ).resolves.toEqual({ reset: true });

    expect(txMock.verificationToken.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: sha256Hex("raw-reset-token-value") } }),
    );
    expect(txMock.verificationToken.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: "vt-reset", consumedAt: null, expiresAt: { gt: expect.any(Date) } },
      data: { consumedAt: expect.any(Date) },
    });
    expect(txMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { passwordHash: `argon2id:${NEW_PASSWORD}` },
      select: { id: true, role: true },
    });
    expect(txMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(txMock.verificationToken.updateMany).toHaveBeenNthCalledWith(2, {
      where: { userId: "user-1", type: "PASSWORD_RESET", consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "user-1",
        action: "auth.password_reset",
        entityId: "user-1",
        ip: "203.0.113.9",
      }),
    );
  });

  it("rejects consumed, expired, unknown and wrong-type reset tokens without side effects", async () => {
    const base = {
      id: "vt-reset",
      userId: "user-1",
      type: "PASSWORD_RESET",
      consumedAt: null as Date | null,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      user: { id: "user-1", email: PASSWORD_USER.email, name: PASSWORD_USER.name, role: "CUSTOMER", isActive: true },
    };
    const cases = [
      null,
      { ...base, consumedAt: new Date() },
      { ...base, expiresAt: new Date(Date.now() - 1_000) },
      { ...base, type: "EMAIL_VERIFY" },
      { ...base, user: { ...base.user, isActive: false } },
    ];

    for (const record of cases) {
      txMock.verificationToken.findUnique.mockResolvedValue(record);
      await expect(
        resetPassword({ token: "some-token-value-1234567890", newPassword: NEW_PASSWORD }),
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(txMock.user.update).not.toHaveBeenCalled();
    expect(txMock.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(txMock.verificationToken.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a reset token that was already consumed by a concurrent request", async () => {
    txMock.verificationToken.findUnique.mockResolvedValue({
      id: "vt-reset",
      userId: "user-1",
      type: "PASSWORD_RESET",
      consumedAt: null,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      user: { id: "user-1", email: PASSWORD_USER.email, name: PASSWORD_USER.name, role: "CUSTOMER", isActive: true },
    });
    txMock.verificationToken.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      resetPassword({ token: "some-token-value-1234567890", newPassword: NEW_PASSWORD }),
    ).rejects.toMatchObject({ status: 400 });
    expect(txMock.user.update).not.toHaveBeenCalled();
    expect(txMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it("validates password policy before touching the database", async () => {
    await expect(
      resetPassword({ token: "some-token-value-1234567890", newPassword: "weakpassword" }),
    ).rejects.toMatchObject({ status: 422 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("email verification lifecycle", () => {
  it("creates a hashed 24-hour verify token and sends the link during registration", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({
      id: "user-1",
      email: "asha@example.com",
      name: "Asha Rao",
      role: "CUSTOMER",
      emailVerifiedAt: null,
    });
    dbMock.refreshToken.create.mockResolvedValue({ id: "rt-1" });
    const before = Date.now();

    const result = await registerUser({
      name: "Asha Rao",
      email: "asha@example.com",
      password: OLD_PASSWORD,
      ip: "203.0.113.7",
    });

    expect(result.user).toMatchObject({
      id: "user-1",
      email: "asha@example.com",
      role: "CUSTOMER",
      emailVerified: false,
    });
    expect(result.tokens.accessToken).toEqual(expect.any(String));
    expect(result.tokens.refreshToken).toEqual(expect.any(String));
    expect(dbMock.refreshToken.create).toHaveBeenCalledTimes(1);

    expect(txMock.verificationToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", type: "EMAIL_VERIFY", consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    const created = txMock.verificationToken.create.mock.calls[0]?.[0] as {
      data: { userId: string; type: string; tokenHash: string; expiresAt: Date };
    };
    const rawToken = extractTokenFromEmail("verify-email");
    expect(created.data.type).toBe("EMAIL_VERIFY");
    expect(created.data.tokenHash).toBe(sha256Hex(rawToken));
    expect(created.data.tokenHash).not.toBe(rawToken);
    const ttlMs = created.data.expiresAt.getTime() - before;
    expect(ttlMs).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000 - 1_000);
    expect(ttlMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 5_000);

    const sent = sendEmail.mock.calls[0]?.[0] as { to: string; subject: string; text: string };
    expect(sent.to).toBe("asha@example.com");
    expect(sent.subject).toBe("Verify your ShopGrade email address");
    expect(sent.text).toContain(`${APP_URL}/verify-email?token=${rawToken}`);
    expect(sent.text).toContain("24 hours");
  });

  it("does not fail registration when verification email delivery fails", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({
      id: "user-1",
      email: "asha@example.com",
      name: "Asha Rao",
      role: "CUSTOMER",
      emailVerifiedAt: null,
    });
    dbMock.refreshToken.create.mockResolvedValue({ id: "rt-1" });
    sendEmail.mockRejectedValue(new Error("mail provider down"));

    const result = await registerUser({
      name: "Asha Rao",
      email: "asha@example.com",
      password: OLD_PASSWORD,
    });
    expect(result.user.email).toBe("asha@example.com");
    expect(result.tokens.refreshToken).toEqual(expect.any(String));
  });

  it("verifies an email with a valid token and records an audit log", async () => {
    txMock.verificationToken.findUnique.mockResolvedValue({
      id: "vt-verify",
      userId: "user-1",
      type: "EMAIL_VERIFY",
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      user: {
        id: "user-1",
        email: PASSWORD_USER.email,
        role: "CUSTOMER",
        isActive: true,
        emailVerifiedAt: null,
      },
    });
    txMock.verificationToken.updateMany.mockResolvedValue({ count: 1 });

    await expect(verifyEmail({ token: "raw-verify-token-value", ip: "203.0.113.9" })).resolves.toEqual({
      verified: true,
      email: PASSWORD_USER.email,
      alreadyVerified: false,
    });

    expect(txMock.verificationToken.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: sha256Hex("raw-verify-token-value") } }),
    );
    expect(txMock.verificationToken.updateMany).toHaveBeenCalledWith({
      where: { id: "vt-verify", consumedAt: null, expiresAt: { gt: expect.any(Date) } },
      data: { consumedAt: expect.any(Date) },
    });
    expect(txMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { emailVerifiedAt: expect.any(Date) },
    });
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "user-1",
        action: "auth.email_verified",
        entityId: "user-1",
        ip: "203.0.113.9",
      }),
    );
  });

  it("rejects reused, expired and non-verification tokens", async () => {
    const base = {
      id: "vt-verify",
      userId: "user-1",
      type: "EMAIL_VERIFY",
      consumedAt: null as Date | null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      user: { id: "user-1", email: PASSWORD_USER.email, role: "CUSTOMER", isActive: true, emailVerifiedAt: null },
    };
    for (const record of [
      { ...base, consumedAt: new Date() },
      { ...base, expiresAt: new Date(Date.now() - 1_000) },
      { ...base, type: "PASSWORD_RESET" },
    ]) {
      txMock.verificationToken.findUnique.mockResolvedValue(record);
      await expect(verifyEmail({ token: "some-token-value-1234567890" })).rejects.toMatchObject({
        status: 400,
      });
    }
    expect(txMock.user.update).not.toHaveBeenCalled();
  });

  it("resends verification only for unverified accounts", async () => {
    dbMock.user.findUnique.mockResolvedValue({
      ...PASSWORD_USER,
      emailVerifiedAt: new Date(),
    });
    await expect(resendVerificationEmail({ userId: "user-1" })).resolves.toEqual({ requested: true });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();

    vi.clearAllMocks();
    dbMock.$transaction.mockImplementation((arg: unknown) =>
      (arg as (tx: typeof txMock) => unknown)(txMock),
    );
    txMock.verificationToken.updateMany.mockResolvedValue({ count: 0 });
    txMock.verificationToken.create.mockResolvedValue({ id: "vt-2" });
    dbMock.user.findUnique.mockResolvedValue({ ...PASSWORD_USER, emailVerifiedAt: null });

    await expect(resendVerificationEmail({ userId: "user-1", ip: "203.0.113.9" })).resolves.toEqual({
      requested: true,
    });
    expect(txMock.verificationToken.create).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "auth.verification_resent" }),
    );
  });
});

describe("change password", () => {
  it("rejects an incorrect current password without updating or revoking anything", async () => {
    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);
    await expect(
      changePassword({
        userId: "user-1",
        currentPassword: "WrongPassword#2026",
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toMatchObject({ status: 400, message: "Current password is incorrect" });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });

  it("updates the hash, revokes all refresh tokens and requires re-login", async () => {
    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);
    txMock.refreshToken.updateMany.mockResolvedValue({ count: 4 });

    await expect(
      changePassword({
        userId: "user-1",
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
        ip: "203.0.113.9",
      }),
    ).resolves.toEqual({ ok: true, requiresReLogin: true });

    expect(txMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { passwordHash: `argon2id:${NEW_PASSWORD}` },
    });
    expect(txMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(txMock.verificationToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", type: "PASSWORD_RESET", consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "auth.password_changed",
        entityId: "user-1",
        metadata: { sessionsRevoked: 4 },
        ip: "203.0.113.9",
      }),
    );
  });

  it("rejects OAuth-only accounts, weak passwords and unchanged passwords", async () => {
    dbMock.user.findUnique.mockResolvedValue({ ...PASSWORD_USER, passwordHash: null });
    await expect(
      changePassword({
        userId: "user-1",
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();

    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);
    await expect(
      changePassword({ userId: "user-1", currentPassword: OLD_PASSWORD, newPassword: "weak" }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      changePassword({ userId: "user-1", currentPassword: OLD_PASSWORD, newPassword: OLD_PASSWORD }),
    ).rejects.toMatchObject({ status: 422 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("account deletion", () => {
  it("requires the correct password for password accounts", async () => {
    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);

    await expect(deleteAccount({ userId: "user-1" })).rejects.toMatchObject({ status: 400 });
    await expect(
      deleteAccount({ userId: "user-1", password: "WrongPassword#2026" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });

  it("writes an audit record before deleting the customer inside one transaction", async () => {
    dbMock.user.findUnique.mockResolvedValue(PASSWORD_USER);
    const order: string[] = [];
    txMock.auditLog.create.mockImplementation(async () => {
      order.push("audit");
      return { id: "audit-delete" };
    });
    txMock.user.delete.mockImplementation(async () => {
      order.push("delete");
      return { id: "user-1" };
    });

    await expect(
      deleteAccount({ userId: "user-1", password: OLD_PASSWORD, ip: "203.0.113.9" }),
    ).resolves.toEqual({ deleted: true });

    expect(txMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "user-1",
        actorRole: "CUSTOMER",
        action: "account.deleted",
        entityType: "User",
        entityId: "user-1",
        ip: "203.0.113.9",
      }),
    });
    expect(txMock.user.delete).toHaveBeenCalledWith({ where: { id: "user-1" } });
    expect(order).toEqual(["audit", "delete"]);
  });

  it("requires typed DELETE confirmation for OAuth-only accounts", async () => {
    dbMock.user.findUnique.mockResolvedValue({ ...PASSWORD_USER, passwordHash: null });

    await expect(deleteAccount({ userId: "user-1" })).rejects.toMatchObject({ status: 400 });
    await expect(
      deleteAccount({ userId: "user-1", confirm: "delete", password: OLD_PASSWORD }),
    ).rejects.toMatchObject({ status: 400 });
    expect(txMock.user.delete).not.toHaveBeenCalled();

    await expect(deleteAccount({ userId: "user-1", confirm: "DELETE" })).resolves.toEqual({
      deleted: true,
    });
    expect(txMock.user.delete).toHaveBeenCalledWith({ where: { id: "user-1" } });
  });

  it("blocks admin and seller accounts from storefront self-deletion", async () => {
    for (const role of ["ADMIN", "SELLER"] as const) {
      dbMock.user.findUnique.mockResolvedValue({ ...PASSWORD_USER, role });
      await expect(
        deleteAccount({ userId: "user-1", password: OLD_PASSWORD, confirm: "DELETE" }),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("address book service", () => {
  it("makes the first address the default automatically", async () => {
    txMock.address.count.mockResolvedValue(0);
    const address = await createAddress("user-1", { ...addressInput, label: "  " });

    expect(txMock.address.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", isDefault: true },
      data: { isDefault: false },
    });
    const created = txMock.address.create.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(created.data).toMatchObject({
      userId: "user-1",
      label: "Home",
      line2: null,
      country: "IN",
      isDefault: true,
    });
    expect(address).toMatchObject({
      id: "addr-new",
      label: "Home",
      isDefault: true,
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
    });
  });

  it("keeps additional non-default addresses non-default", async () => {
    txMock.address.count.mockResolvedValue(2);
    const address = await createAddress("user-1", {
      ...addressInput,
      label: "Work",
      line2: "Floor 2",
      isDefault: false,
    });

    expect(txMock.address.updateMany).not.toHaveBeenCalled();
    const created = txMock.address.create.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(created.data).toMatchObject({ label: "Work", line2: "Floor 2", isDefault: false });
    expect(address.isDefault).toBe(false);
  });

  it("unsets existing defaults when a new address is marked default", async () => {
    txMock.address.count.mockResolvedValue(1);
    await createAddress("user-1", { ...addressInput, label: "Work", isDefault: true });

    expect(txMock.address.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", isDefault: true },
      data: { isDefault: false },
    });
    const created = txMock.address.create.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(created.data.isDefault).toBe(true);
  });

  it("enforces ownership on update and leaves other users' addresses untouched", async () => {
    txMock.address.findFirst.mockResolvedValue(null);
    await expect(
      updateAddress("user-1", "addr-other", { label: "Hijacked" }),
    ).rejects.toMatchObject({ status: 404 });

    expect(txMock.address.findFirst).toHaveBeenCalledWith({
      where: { id: "addr-other", userId: "user-1" },
      select: { id: true, isDefault: true },
    });
    expect(txMock.address.update).not.toHaveBeenCalled();
    expect(txMock.address.updateMany).not.toHaveBeenCalled();
  });

  it("sets a new default and unsets the previous default for the same user only", async () => {
    txMock.address.findFirst.mockResolvedValue({ id: "addr-2", isDefault: false });
    const updated = await updateAddress("user-1", "addr-2", { isDefault: true, label: "Work" });

    expect(txMock.address.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", isDefault: true, id: { not: "addr-2" } },
      data: { isDefault: false },
    });
    expect(txMock.address.update).toHaveBeenCalledWith({
      where: { id: "addr-2" },
      data: { label: "Work", isDefault: true },
    });
    expect(updated.isDefault).toBe(true);
    expect(updated.id).toBe("addr-2");
  });

  it("never leaves the account without a default when updating the current default", async () => {
    txMock.address.findFirst.mockResolvedValue({ id: "addr-1", isDefault: true });
    const updated = await updateAddress("user-1", "addr-1", {
      isDefault: false,
      line2: "   ",
    });

    expect(txMock.address.updateMany).not.toHaveBeenCalled();
    expect(txMock.address.update).toHaveBeenCalledWith({
      where: { id: "addr-1" },
      data: { line2: null, isDefault: true },
    });
    expect(updated.isDefault).toBe(true);
  });

  it("enforces ownership on delete", async () => {
    txMock.address.findFirst.mockResolvedValue(null);
    await expect(deleteAddress("user-1", "addr-other")).rejects.toMatchObject({ status: 404 });
    expect(txMock.address.delete).not.toHaveBeenCalled();
  });

  it("promotes the next address to default when the default is deleted", async () => {
    txMock.address.findFirst
      .mockResolvedValueOnce({ id: "addr-1", isDefault: true })
      .mockResolvedValueOnce({ id: "addr-2" });

    await expect(deleteAddress("user-1", "addr-1")).resolves.toEqual({ deleted: true });

    expect(txMock.address.delete).toHaveBeenCalledWith({ where: { id: "addr-1" } });
    expect(txMock.address.update).toHaveBeenCalledWith({
      where: { id: "addr-2" },
      data: { isDefault: true },
    });
  });

  it("does not promote anything when a non-default address is deleted", async () => {
    txMock.address.findFirst.mockResolvedValueOnce({ id: "addr-2", isDefault: false });
    await expect(deleteAddress("user-1", "addr-2")).resolves.toEqual({ deleted: true });
    expect(txMock.address.delete).toHaveBeenCalledWith({ where: { id: "addr-2" } });
    expect(txMock.address.update).not.toHaveBeenCalled();
  });

  it("lists only the signed-in user's addresses as serializable DTOs", async () => {
    dbMock.address.findMany.mockResolvedValue([
      addressRow(),
      addressRow({ id: "addr-2", label: "Work", isDefault: false, line2: "Floor 2" }),
    ]);

    const addresses = await listAddresses("user-1");

    expect(dbMock.address.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    expect(addresses).toHaveLength(2);
    expect(addresses[0]).toEqual({
      id: "addr-1",
      label: "Home",
      fullName: "Asha Rao",
      phone: "+91 98765 43210",
      line1: "12 Meadow Lane",
      line2: null,
      city: "Pune",
      state: "Maharashtra",
      postalCode: "411001",
      country: "IN",
      isDefault: true,
      createdAt: "2026-01-02T03:04:05.000Z",
      updatedAt: "2026-01-03T03:04:05.000Z",
    });
    expect(addresses[1]?.line2).toBe("Floor 2");
    expect(JSON.parse(JSON.stringify(addresses))).toEqual(addresses);
  });
});
