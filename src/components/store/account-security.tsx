"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRound, MailCheck, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { apiFetch } from "@/lib/api-client";
import { resetGradeClientSession } from "@/lib/grade-client-session";

function passwordPolicyError(password: string): string | null {
  if (
    password.length < 10 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password)
  ) {
    return "Password must be at least 10 characters with uppercase, lowercase and a number.";
  }
  return null;
}

function ChangePasswordCard() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ ok: boolean; requiresReLogin: boolean }>("/api/auth/password/change", {
        method: "POST",
        json: { currentPassword, newPassword },
      }),
    onSuccess: () => {
      toast.success("Password updated. Please sign in again.");
      resetGradeClientSession();
      queryClient.clear();
      router.push("/login?reset=1");
      router.refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }
    const policyError = passwordPolicyError(newPassword);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (newPassword === currentPassword) {
      setError("New password must be different from your current password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    mutation.mutate();
  }

  return (
    <form onSubmit={submit} className="rounded-[28px] bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sand text-moss">
          <KeyRound className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h3 className="font-display text-lg font-bold tracking-[-0.025em]">Change password</h3>
          <p className="mt-1 text-sm text-muted">
            Updating your password signs you out on every device, including this one.
          </p>
        </div>
      </div>
      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm font-medium text-berry"
        >
          {error}
        </div>
      ) : null}
      <div className="mt-4 flex flex-col gap-4">
        <Input
          label="Current password"
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
        />
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint="At least 10 characters with uppercase, lowercase and a number."
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
        <Input
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
      </div>
      <Button type="submit" className="mt-5 w-full" disabled={mutation.isPending}>
        {mutation.isPending ? "Updating password..." : "Update password"}
      </Button>
    </form>
  );
}

function DeleteAccountCard({ hasPassword }: { hasPassword: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ deleted: boolean }>("/api/account", {
        method: "DELETE",
        json: hasPassword ? { password } : { confirm: confirmText },
      }),
    onSuccess: () => {
      toast.success("Your account has been deleted");
      resetGradeClientSession();
      queryClient.clear();
      router.push("/");
      router.refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  function cancel() {
    setConfirming(false);
    setPassword("");
    setConfirmText("");
    setError(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (hasPassword && !password) {
      setError("Enter your password to confirm account deletion.");
      return;
    }
    if (!hasPassword && confirmText !== "DELETE") {
      setError("Type DELETE to confirm account deletion.");
      return;
    }
    mutation.mutate();
  }

  const blocked = hasPassword ? password.length === 0 : confirmText !== "DELETE";

  return (
    <div className="rounded-[28px] bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f9dfe5] text-berry">
          <Trash2 className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h3 className="font-display text-lg font-bold tracking-[-0.025em]">Delete account</h3>
          <p className="mt-1 text-sm text-muted">
            Permanently remove your profile, saved addresses and active sessions. Past orders are
            kept for our records.
          </p>
        </div>
      </div>

      {!confirming ? (
        <Button
          variant="secondary"
          className="mt-4 w-full text-berry hover:bg-[#f9dfe5]"
          onClick={() => setConfirming(true)}
        >
          Delete account
        </Button>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
          <div className="flex items-start gap-2.5 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm text-berry">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="font-medium">
              This action cannot be undone. {hasPassword
                ? "Enter your password to confirm."
                : "Your account uses Google sign-in. Type DELETE to confirm."}
            </p>
          </div>
          {error ? (
            <div role="alert" className="text-sm font-medium text-berry">
              {error}
            </div>
          ) : null}
          {hasPassword ? (
            <Input
              label="Confirm your password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          ) : (
            <Input
              label="Type DELETE to confirm"
              autoComplete="off"
              placeholder="DELETE"
              required
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
            />
          )}
          <div className="flex flex-col gap-2">
            <Button type="submit" variant="danger" disabled={mutation.isPending || blocked}>
              {mutation.isPending ? "Deleting account..." : "Permanently delete account"}
            </Button>
            <Button type="button" variant="secondary" onClick={cancel} disabled={mutation.isPending}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function AccountSecurity({
  email,
  emailVerified,
  hasPassword,
}: {
  email: string;
  emailVerified: boolean;
  hasPassword: boolean;
}) {
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const resendMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ ok: boolean; message: string }>("/api/auth/verify-email/resend", {
        method: "POST",
      }),
    onSuccess: (data) => {
      setResendMessage(data.message);
      toast.success("Verification email requested");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <section aria-labelledby="security-heading" className="flex flex-col gap-4">
      <h2 id="security-heading" className="font-display text-2xl font-bold tracking-[-0.03em]">
        Security
      </h2>

      <div className="rounded-[28px] bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sand text-moss">
            <MailCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-bold tracking-[-0.025em]">
                Email verification
              </h3>
              <Badge tone={emailVerified ? "green" : "amber"}>
                {emailVerified ? "Verified" : "Not verified"}
              </Badge>
            </div>
            <p className="mt-1 break-all text-sm text-muted">{email}</p>
          </div>
        </div>
        {emailVerified ? (
          <p className="mt-3 text-sm text-muted">
            Your email address is confirmed. We will use it for order updates and receipts.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm text-muted">
              Verify your email so we can send order confirmations and help you recover your
              account.
            </p>
            {resendMessage ? (
              <div
                role="status"
                className="mt-3 rounded-2xl bg-[#dcefe4] px-4 py-3 text-sm font-medium text-forest"
              >
                {resendMessage}
              </div>
            ) : null}
            <Button
              variant="secondary"
              className="mt-4 w-full"
              onClick={() => resendMutation.mutate()}
              disabled={resendMutation.isPending}
            >
              {resendMutation.isPending ? "Sending..." : "Resend verification email"}
            </Button>
          </>
        )}
      </div>

      {hasPassword ? (
        <ChangePasswordCard />
      ) : (
        <div className="rounded-[28px] bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sand text-moss">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-lg font-bold tracking-[-0.025em]">Password</h3>
              <p className="mt-1 text-sm text-muted">
                You sign in with Google, so this account does not have a password yet. Use Forgot
                password to set one for email sign-in.
              </p>
            </div>
          </div>
          <Link
            href="/forgot-password"
            className={buttonStyles({ variant: "secondary", className: "mt-4 w-full" })}
          >
            Set a password
          </Link>
        </div>
      )}

      <DeleteAccountCard hasPassword={hasPassword} />
    </section>
  );
}
