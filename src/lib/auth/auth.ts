import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { getAuthSecret, getEnv, isGoogleOAuthConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import { verifyGoogleIdToken } from "@/lib/auth/google-token";
import { upsertOAuthUser } from "@/lib/services/auth-service";
import { writeAuditLog } from "@/lib/services/audit-service";

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Auth.js (NextAuth v5) configuration for ShopGrade.
 *
 * Google is the only provider. The OAuth callback lives at
 * `/api/auth/callback/google`. Sign-in always verifies the Google ID token on
 * the server before linking or creating a local account, and attaches the
 * local role to the encrypted HTTP-only Auth.js session cookie.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: getAuthSecret(),
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
    updateAge: 24 * 60 * 60,
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: isGoogleOAuthConfigured()
    ? [
        Google({
          clientId: getEnv().GOOGLE_CLIENT_ID,
          clientSecret: getEnv().GOOGLE_CLIENT_SECRET,
          authorization: {
            params: {
              prompt: "select_account",
              access_type: "offline",
              scope: "openid email profile",
            },
          },
        }),
      ]
    : [],
  callbacks: {
    async signIn({ user, account }) {
      if (!account || account.provider !== "google") return false;
      const idToken = (account as { id_token?: string }).id_token;
      try {
        const claims = await verifyGoogleIdToken(idToken ?? "", {
          audience: getEnv().GOOGLE_CLIENT_ID ?? "",
        });
        if (!claims.emailVerified) {
          logger.warn({ sub: claims.sub }, "rejected Google sign-in with unverified email");
          return false;
        }
        const dbUser = await upsertOAuthUser({
          provider: "google",
          providerAccountId: claims.sub,
          email: claims.email,
          name: claims.name ?? user.name ?? claims.email.split("@")[0] ?? "Customer",
          emailVerified: true,
        });
        user.id = dbUser.id;
        user.email = dbUser.email;
        user.name = dbUser.name;
        user.role = dbUser.role;
        await writeAuditLog({
          actorId: dbUser.id,
          actorRole: dbUser.role,
          action: "auth.oauth_login",
          entityType: "User",
          entityId: dbUser.id,
          metadata: { provider: "google", nextAuth: true },
        });
        return true;
      } catch (error) {
        logger.warn(
          { err: error instanceof Error ? error.message : String(error) },
          "Google sign-in rejected",
        );
        return false;
      }
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role ?? "CUSTOMER";
        if (user.email) token.email = user.email;
        if (user.name) token.name = user.name;
      }
      return token;
    },
    async session({ session, token }) {
      const claims = token as typeof token & { id?: string; role?: "CUSTOMER" | "SELLER" | "ADMIN" };
      session.user.id = claims.id ?? token.sub ?? "";
      session.user.role = claims.role ?? "CUSTOMER";
      if (token.email) session.user.email = token.email;
      if (token.name) session.user.name = token.name;
      return session;
    },
  },
});
