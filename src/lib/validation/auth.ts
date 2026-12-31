import { z } from "zod";
import {
  addressSchema,
  emailSchema,
  passwordIssues,
  passwordSchema,
} from "@/lib/validation/schemas";

/**
 * Password rule used for choosing a new password (registration, reset, change).
 * Mirrors the server-side Argon2 policy: at least 10 characters with lowercase,
 * uppercase and numeric characters.
 */
export const newPasswordSchema = passwordSchema.superRefine((value, ctx) => {
  const issues = passwordIssues(value);
  if (issues.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Password must contain ${issues.join(", ")}`,
    });
  }
});

export const authTokenSchema = z
  .string()
  .trim()
  .min(20, "This link is invalid or incomplete")
  .max(256, "This link is invalid or incomplete")
  .regex(/^[A-Za-z0-9_-]+$/, "This link is invalid or incomplete");

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: authTokenSchema,
  password: newPasswordSchema,
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: newPasswordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

export const verifyEmailSchema = z.object({
  token: authTokenSchema,
});

export const deleteAccountSchema = z.object({
  password: z.string().max(128).optional(),
  confirm: z.string().max(32).optional(),
});

export const addressCreateSchema = addressSchema.extend({
  label: z.string().trim().min(1, "Label is too short").max(40, "Label is too long").optional(),
  isDefault: z.boolean().optional(),
});

export const addressUpdateSchema = addressCreateSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update",
  });

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
export type AddressCreateInput = z.infer<typeof addressCreateSchema>;
export type AddressUpdateInput = z.infer<typeof addressUpdateSchema>;
