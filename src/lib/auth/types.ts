export type AppRole = "CUSTOMER" | "SELLER" | "ADMIN";

export const APP_ROLES: readonly AppRole[] = ["CUSTOMER", "SELLER", "ADMIN"];

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: AppRole;
}

export interface AccessTokenInput extends SessionUser {
  emailVerified: boolean;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenMaxAgeSeconds: number;
  refreshTokenMaxAgeSeconds: number;
}
