import { randomUUID } from "node:crypto";
import { Prisma, type Role } from "@prisma/client";
import { db } from "@/lib/db";
import { generateOpaqueToken, sha256Hex } from "@/lib/crypto";
import { badRequest, conflict, forbidden, unauthorized, unprocessable } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  hashPassword,
  passwordPolicyIssues,
  verifyPassword,
} from "@/lib/auth/password";
import {
  refreshTokenTtlSeconds,
  signAccessToken,
} from "@/lib/auth/tokens";
import type { AppRole, TokenPair } from "@/lib/auth/types";
import { mergeGuestCart } from "@/lib/services/cart-service";
import { writeAuditLog } from "@/lib/services/audit-service";
import { sendEmail } from "@/lib/email/resend";
import {
  renderPasswordResetEmail,
  renderVerifyEmail,
} from "@/lib/email/auth-emails";

export const VERIFICATION_TOKEN_TYPES = {
  passwordReset: "PASSWORD_RESET",
  emailVerify: "EMAIL_VERIFY",
} as const;

export type VerificationTokenType =
  (typeof VERIFICATION_TOKEN_TYPES)[keyof typeof VERIFICATION_TOKEN_TYPES];

export const PASSWORD_RESET_TTL_MINUTES = 30;
export const EMAIL_VERIFY_TTL_HOURS = 24;

const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60 * 1000;
const EMAIL_VERIFY_TTL_MS = EMAIL_VERIFY_TTL_HOURS * 60 * 60 * 1000;

interface DbUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  emailVerifiedAt: Date | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  emailVerified: boolean;
}

export interface AuthResult {
  user: AuthUser;
  tokens: TokenPair;
  mergedCart: boolean;
}

let dummyHashCache: string | null = null;

async function getDummyHash(): Promise<string> {
  if (!dummyHashCache) {
    dummyHashCache = await hashPassword("dummy-password-for-timing-equalization");
  }
  return dummyHashCache;
}

function buildAppLink(path: string): string {
  const base = getEnv().APP_URL.replace(/\/+$/, "");
  return `${base}${path}`;
}

function redactSecrets(error: unknown, secrets: Array<string | null | undefined>): string {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) {
    if (secret) message = message.replaceAll(secret, "[redacted]");
  }
  return message.slice(0, 300);
}

async function issueVerificationToken(
  tx: Prisma.TransactionClient,
  userId: string,
  type: VerificationTokenType,
  ttlMs: number,
): Promise<string> {
  const now = new Date();
  // Any older unused token of the same type becomes invalid as soon as a new one is issued.
  await tx.verificationToken.updateMany({
    where: { userId, type, consumedAt: null },
    data: { consumedAt: now },
  });
  const rawToken = generateOpaqueToken(32);
  await tx.verificationToken.create({
    data: {
      userId,
      type,
      tokenHash: sha256Hex(rawToken),
      expiresAt: new Date(now.getTime() + ttlMs),
    },
  });
  return rawToken;
}

async function buildTokens(
  userId: string,
  user: { email: string; name: string; role: Role; emailVerifiedAt?: Date | null },
  meta?: { familyId: string; rawRefreshToken: string },
): Promise<TokenPair> {
  const env = getEnv();
  const rawRefreshToken = meta?.rawRefreshToken ?? generateOpaqueToken(48);
  const familyId = meta?.familyId ?? randomUUID();
  const expiresAt = new Date(Date.now() + refreshTokenTtlSeconds() * 1000);

  if (!meta) {
    await db().refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: sha256Hex(rawRefreshToken),
        expiresAt,
      },
    });
  }

  const accessToken = await signAccessToken(
    {
      id: userId,
      email: user.email,
      name: user.name,
      role: user.role as AppRole,
      emailVerified: Boolean(user.emailVerifiedAt),
    },
    env.ACCESS_TOKEN_TTL_SECONDS,
  );

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    accessTokenMaxAgeSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenMaxAgeSeconds: refreshTokenTtlSeconds(),
  };
}

async function sendVerificationEmailSafely(user: {
  id: string;
  email: string;
  name: string;
}): Promise<boolean> {
  let rawToken: string | null = null;
  try {
    rawToken = await db().$transaction((tx) =>
      issueVerificationToken(
        tx,
        user.id,
        VERIFICATION_TOKEN_TYPES.emailVerify,
        EMAIL_VERIFY_TTL_MS,
      ),
    );
    const verifyUrl = buildAppLink(
      `/verify-email?token=${encodeURIComponent(rawToken)}`,
    );
    const message = renderVerifyEmail({
      to: user.email,
      name: user.name,
      verifyUrl,
      expiresInHours: EMAIL_VERIFY_TTL_HOURS,
    });
    await sendEmail(message);
    return true;
  } catch (error) {
    logger.warn(
      { err: redactSecrets(error, [rawToken]), userId: user.id },
      "verification email could not be created or sent",
    );
    return false;
  }
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
  guestToken?: string | null;
  ip?: string;
}): Promise<AuthResult> {
  const issues = passwordPolicyIssues(input.password);
  if (issues.length > 0) {
    throw unprocessable(`Password must contain ${issues.join(", ")}`);
  }
  const existing = await db().user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existing) {
    throw conflict("An account with this email already exists");
  }
  const passwordHash = await hashPassword(input.password);
  const user = await db().user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      role: "CUSTOMER",
    },
    select: { id: true, email: true, name: true, role: true, emailVerifiedAt: true },
  });
  const tokens = await buildTokens(user.id, user);
  let mergedCart = false;
  if (input.guestToken) {
    try {
      const merged = await mergeGuestCart(user.id, input.guestToken);
      mergedCart = merged.merged;
    } catch {
      mergedCart = false;
    }
  }
  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "auth.register",
    entityType: "User",
    entityId: user.id,
    ip: input.ip,
  });
  // Email delivery is best-effort: a mail outage must never fail registration.
  await sendVerificationEmailSafely(user);
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as AppRole,
      emailVerified: Boolean(user.emailVerifiedAt),
    },
    tokens,
    mergedCart,
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
  guestToken?: string | null;
  ip?: string;
}): Promise<AuthResult> {
  const user = await db().user.findUnique({
    where: { email: input.email },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      passwordHash: true,
      emailVerifiedAt: true,
    },
  });

  if (!user?.passwordHash) {
    const dummyHash = await getDummyHash();
    await verifyPassword(dummyHash, input.password);
    throw unauthorized("Invalid email or password");
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    throw unauthorized("Invalid email or password");
  }
  if (!user.isActive) {
    throw forbidden("This account has been disabled");
  }

  const tokens = await buildTokens(user.id, user);
  let mergedCart = false;
  if (input.guestToken) {
    try {
      const merged = await mergeGuestCart(user.id, input.guestToken);
      mergedCart = merged.merged;
    } catch {
      mergedCart = false;
    }
  }
  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "auth.login",
    entityType: "User",
    entityId: user.id,
    ip: input.ip,
  });
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as AppRole,
      emailVerified: Boolean(user.emailVerifiedAt),
    },
    tokens,
    mergedCart,
  };
}

export type RefreshOutcome =
  | { status: "ok"; result: AuthResult }
  | { status: "invalid"; reused: boolean };

export async function rotateRefreshToken(
  rawRefreshToken: string | undefined | null,
): Promise<RefreshOutcome> {
  if (!rawRefreshToken) return { status: "invalid", reused: false };
  const tokenHash = sha256Hex(rawRefreshToken);
  const now = new Date();

  return db().$transaction(async (tx): Promise<RefreshOutcome> => {
    const existing = await tx.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            isActive: true,
            emailVerifiedAt: true,
          },
        },
      },
    });
    if (!existing) return { status: "invalid", reused: false };

    if (existing.revokedAt) {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { status: "invalid", reused: true };
    }
    if (existing.expiresAt <= now) {
      return { status: "invalid", reused: false };
    }
    if (!existing.user.isActive) {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { status: "invalid", reused: false };
    }

    const claimed = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    if (claimed.count === 0) {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { status: "invalid", reused: true };
    }

    const newRaw = generateOpaqueToken(48);
    const created = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        familyId: existing.familyId,
        tokenHash: sha256Hex(newRaw),
        expiresAt: new Date(Date.now() + refreshTokenTtlSeconds() * 1000),
      },
      select: { id: true },
    });
    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { replacedById: created.id },
    });

    const env = getEnv();
    const emailVerified = Boolean(existing.user.emailVerifiedAt);
    const accessToken = await signAccessToken(
      {
        id: existing.user.id,
        email: existing.user.email,
        name: existing.user.name,
        role: existing.user.role as AppRole,
        emailVerified,
      },
      env.ACCESS_TOKEN_TTL_SECONDS,
    );

    return {
      status: "ok",
      result: {
        user: {
          id: existing.user.id,
          email: existing.user.email,
          name: existing.user.name,
          role: existing.user.role as AppRole,
          emailVerified,
        },
        tokens: {
          accessToken,
          refreshToken: newRaw,
          accessTokenMaxAgeSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
          refreshTokenMaxAgeSeconds: refreshTokenTtlSeconds(),
        },
        mergedCart: false,
      },
    };
  });
}

export async function logoutRefreshToken(
  rawRefreshToken: string | undefined | null,
): Promise<void> {
  if (!rawRefreshToken) return;
  await db().refreshToken.updateMany({
    where: { tokenHash: sha256Hex(rawRefreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export interface OAuthProfile {
  provider: string;
  providerAccountId: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

/**
 * Finds, links or creates the local User + OAuthAccount for a verified OAuth
 * profile. Shared by the Auth.js Google callback and any legacy OAuth caller.
 */
export async function upsertOAuthUser(profile: OAuthProfile): Promise<DbUser> {
  if (!profile.emailVerified) {
    throw unauthorized("Google account email must be verified");
  }

  let user: DbUser | null = await db().user.findFirst({
    where: {
      oauthAccounts: {
        some: {
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
        },
      },
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      emailVerifiedAt: true,
    },
  });

  if (!user) {
    const existingByEmail = await db().user.findUnique({
      where: { email: profile.email },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        emailVerifiedAt: true,
      },
    });
    if (existingByEmail) {
      await db().oAuthAccount.upsert({
        where: {
          provider_providerAccountId: {
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
          },
        },
        update: {},
        create: {
          userId: existingByEmail.id,
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
        },
      });
      user = existingByEmail;
    } else {
      user = await db().user.create({
        data: {
          email: profile.email,
          name: profile.name,
          role: "CUSTOMER",
          emailVerifiedAt: profile.emailVerified ? new Date() : null,
          oauthAccounts: {
            create: {
              provider: profile.provider,
              providerAccountId: profile.providerAccountId,
            },
          },
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          emailVerifiedAt: true,
        },
      });
    }
  }

  if (!user.isActive) throw forbidden("This account has been disabled");
  return user;
}

export async function loginWithOAuth(input: {
  profile: OAuthProfile;
  guestToken?: string | null;
  ip?: string;
}): Promise<AuthResult> {
  const { profile } = input;
  const user = await upsertOAuthUser(profile);
  const tokens = await buildTokens(user.id, user);
  let mergedCart = false;
  if (input.guestToken) {
    try {
      const merged = await mergeGuestCart(user.id, input.guestToken);
      mergedCart = merged.merged;
    } catch {
      mergedCart = false;
    }
  }
  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "auth.oauth_login",
    entityType: "User",
    entityId: user.id,
    metadata: { provider: profile.provider },
    ip: input.ip,
  });
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as AppRole,
      emailVerified: Boolean(user.emailVerifiedAt),
    },
    tokens,
    mergedCart,
  };
}

export interface PasswordResetRequestResult {
  requested: true;
}

/**
 * Starts the password reset flow. Always resolves with the same shape so callers
 * cannot use it to discover whether an email address belongs to an account.
 */
export async function requestPasswordReset(input: {
  email: string;
  ip?: string;
}): Promise<PasswordResetRequestResult> {
  const user = await db().user.findUnique({
    where: { email: input.email },
    select: { id: true, email: true, name: true, role: true, isActive: true },
  });
  if (!user || !user.isActive) {
    return { requested: true };
  }

  let rawToken: string | null = null;
  try {
    rawToken = await db().$transaction((tx) =>
      issueVerificationToken(
        tx,
        user.id,
        VERIFICATION_TOKEN_TYPES.passwordReset,
        PASSWORD_RESET_TTL_MS,
      ),
    );
  } catch (error) {
    logger.warn(
      { err: redactSecrets(error, []), userId: user.id },
      "password reset token could not be created",
    );
    return { requested: true };
  }

  try {
    const resetUrl = buildAppLink(
      `/reset-password?token=${encodeURIComponent(rawToken)}`,
    );
    const message = renderPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetUrl,
      expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
    });
    await sendEmail(message);
  } catch (error) {
    logger.warn(
      { err: redactSecrets(error, [rawToken]), userId: user.id },
      "password reset email could not be sent",
    );
  }

  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "auth.password_reset_requested",
    entityType: "User",
    entityId: user.id,
    ip: input.ip,
  });
  return { requested: true };
}

/**
 * Consumes a single-use PASSWORD_RESET token and updates the password.
 * All refresh tokens for the account are revoked so existing sessions cannot continue.
 */
export async function resetPassword(input: {
  token: string;
  newPassword: string;
  ip?: string;
}): Promise<{ reset: true }> {
  const issues = passwordPolicyIssues(input.newPassword);
  if (issues.length > 0) {
    throw unprocessable(`Password must contain ${issues.join(", ")}`);
  }
  const tokenHash = sha256Hex(input.token);
  const newPasswordHash = await hashPassword(input.newPassword);
  const now = new Date();

  const updatedUser = await db().$transaction(async (tx) => {
    const record = await tx.verificationToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: { id: true, email: true, name: true, role: true, isActive: true },
        },
      },
    });
    if (
      !record ||
      record.type !== VERIFICATION_TOKEN_TYPES.passwordReset ||
      record.consumedAt ||
      record.expiresAt <= now ||
      !record.user.isActive
    ) {
      throw badRequest("This password reset link is invalid or has expired");
    }

    const consumed = await tx.verificationToken.updateMany({
      where: { id: record.id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (consumed.count === 0) {
      throw badRequest("This password reset link is invalid or has expired");
    }

    const user = await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: newPasswordHash },
      select: { id: true, role: true },
    });
    await tx.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.verificationToken.updateMany({
      where: {
        userId: record.userId,
        type: VERIFICATION_TOKEN_TYPES.passwordReset,
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
    return user;
  });

  await writeAuditLog({
    actorId: updatedUser.id,
    actorRole: updatedUser.role,
    action: "auth.password_reset",
    entityType: "User",
    entityId: updatedUser.id,
    ip: input.ip,
  });
  return { reset: true };
}

export interface VerifyEmailResult {
  verified: true;
  email: string;
  alreadyVerified: boolean;
}

/**
 * Consumes a single-use EMAIL_VERIFY token and marks the account email as verified.
 */
export async function verifyEmail(input: {
  token: string;
  ip?: string;
}): Promise<VerifyEmailResult> {
  const tokenHash = sha256Hex(input.token);
  const now = new Date();

  const verified = await db().$transaction(async (tx) => {
    const record = await tx.verificationToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            isActive: true,
            emailVerifiedAt: true,
          },
        },
      },
    });
    if (
      !record ||
      record.type !== VERIFICATION_TOKEN_TYPES.emailVerify ||
      record.consumedAt ||
      record.expiresAt <= now ||
      !record.user.isActive
    ) {
      throw badRequest("This verification link is invalid or has expired");
    }

    const consumed = await tx.verificationToken.updateMany({
      where: { id: record.id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (consumed.count === 0) {
      throw badRequest("This verification link is invalid or has expired");
    }

    await tx.user.update({
      where: { id: record.userId },
      data: { emailVerifiedAt: record.user.emailVerifiedAt ?? now },
    });
    return {
      userId: record.userId,
      email: record.user.email,
      role: record.user.role,
      alreadyVerified: Boolean(record.user.emailVerifiedAt),
    };
  });

  await writeAuditLog({
    actorId: verified.userId,
    actorRole: verified.role,
    action: "auth.email_verified",
    entityType: "User",
    entityId: verified.userId,
    ip: input.ip,
  });
  return { verified: true, email: verified.email, alreadyVerified: verified.alreadyVerified };
}

/**
 * Issues a fresh verification link for an unverified account. Verified accounts and
 * unknown users are silently ignored so the response stays generic.
 */
export async function resendVerificationEmail(input: {
  userId: string;
  ip?: string;
}): Promise<{ requested: true }> {
  const user = await db().user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      emailVerifiedAt: true,
    },
  });
  if (!user || !user.isActive || user.emailVerifiedAt) {
    return { requested: true };
  }
  await sendVerificationEmailSafely(user);
  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "auth.verification_resent",
    entityType: "User",
    entityId: user.id,
    ip: input.ip,
  });
  return { requested: true };
}

/**
 * Changes the password for a signed-in user after verifying the current password.
 * Every refresh token for the account is revoked and the caller clears auth cookies,
 * forcing a fresh sign-in with the new password.
 */
export async function changePassword(input: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  ip?: string;
}): Promise<{ ok: true; requiresReLogin: true }> {
  const issues = passwordPolicyIssues(input.newPassword);
  if (issues.length > 0) {
    throw unprocessable(`Password must contain ${issues.join(", ")}`);
  }
  if (input.currentPassword === input.newPassword) {
    throw unprocessable("New password must be different from your current password");
  }

  const user = await db().user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, isActive: true, passwordHash: true },
  });
  if (!user || !user.isActive) throw unauthorized();
  if (!user.passwordHash) {
    throw badRequest(
      "This account does not have a password yet. Use Forgot password to set one.",
    );
  }
  const valid = await verifyPassword(user.passwordHash, input.currentPassword);
  if (!valid) {
    throw badRequest("Current password is incorrect");
  }

  const newPasswordHash = await hashPassword(input.newPassword);
  const now = new Date();
  const sessionsRevoked = await db().$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: newPasswordHash },
    });
    const revoked = await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.verificationToken.updateMany({
      where: {
        userId: user.id,
        type: VERIFICATION_TOKEN_TYPES.passwordReset,
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
    return revoked.count;
  });

  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "auth.password_changed",
    entityType: "User",
    entityId: user.id,
    metadata: { sessionsRevoked },
    ip: input.ip,
  });
  return { ok: true, requiresReLogin: true };
}

/**
 * Permanently deletes a customer account. Password accounts must confirm with their
 * password; OAuth-only accounts must type DELETE. Orders are detached (userId set null)
 * and retained for accounting, while carts, addresses, tokens and OAuth links cascade.
 */
export async function deleteAccount(input: {
  userId: string;
  password?: string;
  confirm?: string;
  ip?: string;
}): Promise<{ deleted: true }> {
  const user = await db().user.findUnique({
    where: { id: input.userId },
    select: { id: true, email: true, role: true, isActive: true, passwordHash: true },
  });
  if (!user || !user.isActive) throw unauthorized();
  if (user.role !== "CUSTOMER") {
    throw forbidden("Accounts with seller or admin access cannot be deleted from the storefront");
  }

  if (user.passwordHash) {
    const password = input.password ?? "";
    if (!password) {
      throw badRequest("Enter your password to confirm account deletion");
    }
    const valid = await verifyPassword(user.passwordHash, password);
    if (!valid) {
      throw badRequest("Password is incorrect");
    }
  } else if (input.confirm !== "DELETE") {
    throw badRequest("Type DELETE to confirm account deletion");
  }

  await db().$transaction(async (tx) => {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: "account.deleted",
        entityType: "User",
        entityId: user.id,
        metadata: { email: user.email },
        ip: input.ip ?? null,
      },
    });
    await tx.user.delete({ where: { id: user.id } });
  });
  return { deleted: true };
}

export async function getPublicUser(userId: string) {
  const user = await db().user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      createdAt: true,
      emailVerifiedAt: true,
    },
  });
  if (!user) return null;
  const { emailVerifiedAt, ...rest } = user;
  return { ...rest, emailVerified: Boolean(emailVerifiedAt) };
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}
