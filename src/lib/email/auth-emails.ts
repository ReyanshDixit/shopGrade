import type { EmailMessage } from "@/lib/email/resend";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface PasswordResetEmailInput {
  to: string;
  name: string;
  resetUrl: string;
  expiresInMinutes?: number;
}

export function renderPasswordResetEmail(input: PasswordResetEmailInput): EmailMessage {
  const minutes = input.expiresInMinutes ?? 30;
  const name = escapeHtml(input.name.trim() || "there");
  const resetUrl = escapeHtml(input.resetUrl);
  return {
    to: input.to,
    subject: "Reset your ShopGrade password",
    text: [
      `Hi ${input.name.trim() || "there"},`,
      "",
      `We received a request to reset the password for your ShopGrade account. Open the link below to choose a new password. This link expires in ${minutes} minutes and can only be used once:`,
      "",
      input.resetUrl,
      "",
      "If you did not request a password reset, you can safely ignore this email. Your password will not change.",
      "",
      "- ShopGrade",
    ].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;color:#14201a;line-height:1.55;max-width:560px">
  <h2 style="color:#0f3d2e;margin:0 0 16px">Reset your password</h2>
  <p>Hi ${name},</p>
  <p>We received a request to reset the password for your ShopGrade account. Click the button below to choose a new password. This link expires in ${minutes} minutes and can only be used once.</p>
  <p style="margin:24px 0"><a href="${resetUrl}" style="display:inline-block;background:#0f3d2e;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:28px">Reset password</a></p>
  <p style="font-size:13px;color:#5d6b64">If the button does not work, copy and paste this link into your browser:<br><a href="${resetUrl}" style="color:#1f6f54;word-break:break-all">${resetUrl}</a></p>
  <p style="font-size:13px;color:#5d6b64">If you did not request a password reset, you can safely ignore this email. Your password will not change.</p>
  <p>- ShopGrade</p>
</div>`,
  };
}

export interface VerifyEmailMessageInput {
  to: string;
  name: string;
  verifyUrl: string;
  expiresInHours?: number;
}

export function renderVerifyEmail(input: VerifyEmailMessageInput): EmailMessage {
  const hours = input.expiresInHours ?? 24;
  const name = escapeHtml(input.name.trim() || "there");
  const verifyUrl = escapeHtml(input.verifyUrl);
  return {
    to: input.to,
    subject: "Verify your ShopGrade email address",
    text: [
      `Hi ${input.name.trim() || "there"},`,
      "",
      `Welcome to ShopGrade. Please confirm your email address by opening the link below. This link expires in ${hours} hours:`,
      "",
      input.verifyUrl,
      "",
      "If you did not create a ShopGrade account, you can safely ignore this email.",
      "",
      "- ShopGrade",
    ].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;color:#14201a;line-height:1.55;max-width:560px">
  <h2 style="color:#0f3d2e;margin:0 0 16px">Verify your email</h2>
  <p>Hi ${name},</p>
  <p>Welcome to ShopGrade. Please confirm your email address by clicking the button below. This link expires in ${hours} hours.</p>
  <p style="margin:24px 0"><a href="${verifyUrl}" style="display:inline-block;background:#0f3d2e;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:28px">Verify email</a></p>
  <p style="font-size:13px;color:#5d6b64">If the button does not work, copy and paste this link into your browser:<br><a href="${verifyUrl}" style="color:#1f6f54;word-break:break-all">${verifyUrl}</a></p>
  <p style="font-size:13px;color:#5d6b64">If you did not create a ShopGrade account, you can safely ignore this email.</p>
  <p>- ShopGrade</p>
</div>`,
  };
}
