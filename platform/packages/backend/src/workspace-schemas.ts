import { z } from "zod";
import { workspaceIdSchema } from "./schemas";

export const memberRoleSchema = z.enum(["owner", "admin", "member"]);

export const apiKeyScopeSchema = z.enum(["read", "write", "billing", "admin"]);

export const memberEmailSchema = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .email()
  .transform((value) => value.toLowerCase());

export const listMembersInputSchema = z.object({
  workspaceId: workspaceIdSchema,
});

export const addMemberInputSchema = z.object({
  workspaceId: workspaceIdSchema,
  email: memberEmailSchema,
  name: z.string().trim().min(1).max(80).optional(),
  role: memberRoleSchema.default("member"),
});

export const removeMemberInputSchema = z.object({
  workspaceId: workspaceIdSchema,
  id: z.string().trim().min(3).max(80),
});

export const listApiKeysInputSchema = z.object({
  workspaceId: workspaceIdSchema,
});

export const createApiKeyInputSchema = z.object({
  workspaceId: workspaceIdSchema,
  name: z.string().trim().min(1).max(60),
  scopes: z.array(apiKeyScopeSchema).min(1).max(4).optional(),
});

export const revokeApiKeyInputSchema = z.object({
  workspaceId: workspaceIdSchema,
  id: z.string().trim().min(3).max(80),
});
