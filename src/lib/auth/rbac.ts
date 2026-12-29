import type { AppRole } from "@/lib/auth/types";

export type Permission =
  | "product:read"
  | "product:write"
  | "order:read:own"
  | "order:read:any"
  | "order:manage"
  | "dashboard:admin"
  | "dashboard:seller"
  | "user:manage"
  | "metrics:read";

const PERMISSIONS: Record<AppRole, readonly Permission[]> = {
  CUSTOMER: ["product:read", "order:read:own"],
  SELLER: [
    "product:read",
    "product:write",
    "order:read:own",
    "dashboard:seller",
  ],
  ADMIN: [
    "product:read",
    "product:write",
    "order:read:own",
    "order:read:any",
    "order:manage",
    "dashboard:admin",
    "dashboard:seller",
    "user:manage",
    "metrics:read",
  ],
};

export function can(role: AppRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return PERMISSIONS[role].includes(permission);
}

export function requirePermission(role: AppRole, permission: Permission): boolean {
  return can(role, permission);
}

export function canAccessAdmin(role: AppRole | null | undefined): boolean {
  return can(role, "dashboard:seller") || can(role, "dashboard:admin");
}
