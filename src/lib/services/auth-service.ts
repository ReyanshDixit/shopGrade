import { randomUUID } from "node:crypto";
import { Prisma, type Role } from "@prisma/client";
import { db } from "@/lib/db";
import { generateOpaqueToken, sha256Hex } from "@/lib/crypto";
import { conflict, forbidden, unauthorized, unprocessable } from "@/lib/errors";
import { getEnv } from "@/lib/env";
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

interface DbUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  emailVerifiedAt: Date | null;
}

export interface AuthResult {
  user: { id: string; email: string; name: string; role: AppRole };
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

async function buildTokens(
  userId: string,
  user: { email: string; name: string; role: Role },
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
      emailVerified: false,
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
    select: { id: true, email: true, name: true, role: true },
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
  return {
    user: { ...user, role: user.role as AppRole },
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
          select: { id: true, email: true, name: true, role: true, isActive: true },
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
    const accessToken = await signAccessToken(
      {
        id: existing.user.id,
        email: existing.user.email,
        name: existing.user.name,
        role: existing.user.role as AppRole,
        emailVerified: false,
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

export async function loginWithOAuth(input: {
  profile: OAuthProfile;
  guestToken?: string | null;
  ip?: string;
}): Promise<AuthResult> {
  const { profile } = input;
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
      await db().oAuthAccount.create({
        data: {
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
    },
    tokens,
    mergedCart,
  };
}

export async function getPublicUser(userId: string) {
  return db().user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  });
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}
