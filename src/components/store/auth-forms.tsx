"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonStyles } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { apiFetch } from "@/lib/api-client";
import { resetGradeClientSession } from "@/lib/grade-client-session";

interface AuthResponse {
  user: {
    id: string;
    name: string;
    email: string;
    role: "CUSTOMER" | "SELLER" | "ADMIN";
    emailVerified?: boolean;
  };
  mergedCart: boolean;
}

const PASSWORD_HINT = "At least 10 characters with uppercase, lowercase and a number.";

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

function safeNext(next: string | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  return next;
}

function destinationFor(user: AuthResponse["user"], next: string | undefined): string {
  if (user.role === "ADMIN") return safeNext(next) ?? "/admin";
  if (user.role === "SELLER") return safeNext(next) ?? "/admin/products";
  return safeNext(next) ?? "/account";
}

function ErrorAlert({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="mt-5 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm font-medium text-berry"
    >
      {message}
    </div>
  );
}

function SuccessNotice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="mt-5 rounded-2xl bg-[#dcefe4] px-4 py-3 text-sm font-medium text-forest"
    >
      {children}
    </div>
  );
}

function GoogleButton({ next, label }: { next?: string; label: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const callbackUrl = safeNext(next) ?? "/dashboard";

  async function continueWithGoogle() {
    setError(null);
    setPending(true);
    try {
      resetGradeClientSession();
      await signIn("google", { callbackUrl });
    } catch {
      setPending(false);
      setError("Could not start Google sign-in. Please try again.");
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void continueWithGoogle()}
        disabled={pending}
        className={buttonStyles({ variant: "secondary", className: "w-full" })}
      >
        {pending ? (
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-moss/30 border-t-moss"
            aria-hidden="true"
          />
        ) : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
            <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.7-.2-2.5H12v4.8h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.9z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.9-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z" />
            <path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10 0 12s.4 3.8 1.2 5.4l4-3.1z" />
            <path fill="#EA4335" d="M12 4.7c1.8 0 3.4.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c.9-2.9 3.6-5 6.8-5z" />
          </svg>
        )}
        {pending ? "Connecting to Google..." : label}
      </button>
      {error ? <ErrorAlert message={error} /> : null}
    </div>
  );
}

export function LoginForm({
  next,
  googleEnabled,
  notice,
}: {
  next?: string;
  googleEnabled: boolean;
  notice?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<AuthResponse>("/api/auth/login", {
        method: "POST",
        json: { email, password },
      }),
    onSuccess: (data) => {
      resetGradeClientSession();
      queryClient.clear();
      queryClient.setQueryData(["me"], data.user);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      toast.success(`Welcome back, ${data.user.name.split(" ")[0]}`);
      router.push(destinationFor(data.user, next));
      router.refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    mutation.mutate();
  }

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em]">Welcome back</h1>
      <p className="mt-2 text-sm text-muted">Sign in to check out faster and track your orders.</p>
      {notice ? <SuccessNotice>{notice}</SuccessNotice> : null}
      {error ? <ErrorAlert message={error} /> : null}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <div className="flex flex-col gap-1.5">
          <Input
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <div className="flex justify-end">
            <Link
              href="/forgot-password"
              className="rounded-full text-xs font-semibold text-moss hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2"
            >
              Forgot password?
            </Link>
          </div>
        </div>
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      {googleEnabled ? (
        <>
          <div className="my-5 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
          <GoogleButton next={next} label="Continue with Google" />
        </>
      ) : null}
      <p className="mt-6 text-center text-sm text-muted">
        New to ShopGrade?{" "}
        <Link
          href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}
          className="font-semibold text-moss hover:underline"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}

export function RegisterForm({ next, googleEnabled }: { next?: string; googleEnabled: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<AuthResponse>("/api/auth/register", {
        method: "POST",
        json: { name, email, password },
      }),
    onSuccess: (data) => {
      resetGradeClientSession();
      queryClient.clear();
      queryClient.setQueryData(["me"], data.user);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      toast.success("Account created. Check your inbox for a verification link.");
      router.push(destinationFor(data.user, next));
      router.refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const policyError = passwordPolicyError(password);
    if (policyError) {
      setError(policyError);
      return;
    }
    mutation.mutate();
  }

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em]">Create your account</h1>
      <p className="mt-2 text-sm text-muted">
        One account for faster checkout, order tracking, and your saved cart. We will email you a
        link to verify your address after you sign up.
      </p>
      {error ? <ErrorAlert message={error} /> : null}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <Input
          label="Full name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint={PASSWORD_HINT}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? "Creating account..." : "Create account"}
        </Button>
      </form>
      {googleEnabled ? (
        <>
          <div className="my-5 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
          <GoogleButton next={next} label="Sign up with Google" />
        </>
      ) : null}
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link
          href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}
          className="font-semibold text-moss hover:underline"
        >
          Sign in
        </Link>
      </p>
      <p className="mt-4 text-center text-xs text-muted">
        By creating an account you agree to our{" "}
        <Link href="/terms" className="font-semibold text-moss hover:underline">
          terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="font-semibold text-moss hover:underline">
          privacy policy
        </Link>
        .
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ ok: boolean; message: string }>("/api/auth/password/forgot", {
        method: "POST",
        json: { email },
      }),
    onSuccess: () => {
      setError(null);
      setSent(true);
    },
    onError: (err: Error) => setError(err.message),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    mutation.mutate();
  }

  if (sent) {
    return (
      <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#dcefe4] text-forest">
          <MailCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
          Check your inbox
        </h1>
        <p className="mt-2 text-sm text-muted">
          If an account exists for <span className="font-semibold text-ink">{email}</span>, we have
          sent a password reset link. It expires in 30 minutes and can be used once.
        </p>
        <p className="mt-3 text-sm text-muted">
          Did not receive it? Check your spam folder, or try again in a few minutes.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Button
            type="button"
            size="lg"
            variant="secondary"
            className="w-full"
            onClick={() => {
              mutation.reset();
              setSent(false);
            }}
          >
            Send another link
          </Button>
          <Link
            href="/login"
            className={buttonStyles({ variant: "ghost", className: "w-full" })}
          >
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em]">Forgot password?</h1>
      <p className="mt-2 text-sm text-muted">
        Enter the email address linked to your account and we will send you a link to choose a new
        password.
      </p>
      {error ? <ErrorAlert message={error} /> : null}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? "Sending link..." : "Send reset link"}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Remembered your password?{" "}
        <Link href="/login" className="font-semibold text-moss hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export function ResetPasswordForm({ token }: { token?: string }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const mutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ ok: boolean }>("/api/auth/password/reset", {
        method: "POST",
        json: { token, password },
      }),
    onSuccess: () => {
      setError(null);
      setDone(true);
      resetGradeClientSession();
      queryClient.removeQueries({ queryKey: ["me"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const policyError = passwordPolicyError(password);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    mutation.mutate();
  }

  if (!token) {
    return (
      <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fbefd2] text-[#7a5410]">
          <CircleAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
          This link is incomplete
        </h1>
        <p className="mt-2 text-sm text-muted">
          Open the reset link from your email again, or request a new one. Reset links expire after
          30 minutes.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link href="/forgot-password" className={buttonStyles({ size: "lg", className: "w-full" })}>
            Request a new link
          </Link>
          <Link href="/login" className={buttonStyles({ variant: "ghost", className: "w-full" })}>
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#dcefe4] text-forest">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
          Password updated
        </h1>
        <p className="mt-2 text-sm text-muted">
          Your password has been changed and all existing sessions were signed out. Sign in again
          with your new password.
        </p>
        <Link
          href="/login?reset=1"
          className={buttonStyles({ size: "lg", className: "mt-6 w-full" })}
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em]">
        Choose a new password
      </h1>
      <p className="mt-2 text-sm text-muted">
        Pick a strong password you have not used before. You will be signed out of all devices.
      </p>
      {error ? <ErrorAlert message={error} /> : null}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint={PASSWORD_HINT}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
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
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? "Updating password..." : "Update password"}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Remembered it?{" "}
        <Link href="/login" className="font-semibold text-moss hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

type VerifyStatus = "verifying" | "success" | "error";

export function VerifyEmailForm({ token }: { token?: string }) {
  const queryClient = useQueryClient();
  const started = useRef(false);
  const [status, setStatus] = useState<VerifyStatus>(token ? "verifying" : "error");
  const [message, setMessage] = useState<string | null>(
    token ? null : "This verification link is incomplete. Open the link from your email again.",
  );

  useEffect(() => {
    if (!token) return;
    if (started.current) return;
    started.current = true;
    apiFetch<{ verified: boolean }>("/api/auth/verify-email", {
      method: "POST",
      json: { token },
    })
      .then(() => {
        setStatus("success");
        void queryClient.invalidateQueries({ queryKey: ["me"] });
      })
      .catch((err: unknown) => {
        setStatus("error");
        setMessage(
          err instanceof Error
            ? err.message
            : "This verification link is invalid or has expired.",
        );
      });
  }, [token, queryClient]);

  if (status === "verifying") {
    return (
      <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8" aria-live="polite">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sand text-moss">
          <MailCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
          Verifying your email
        </h1>
        <p className="mt-2 text-sm text-muted">This will only take a moment.</p>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#dcefe4] text-forest">
          <MailCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
          Email verified
        </h1>
        <p className="mt-2 text-sm text-muted">
          Thanks, your email address is now confirmed. You can continue to your account.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link href="/account" className={buttonStyles({ size: "lg", className: "w-full" })}>
            Go to account
          </Link>
          <Link href="/login" className={buttonStyles({ variant: "ghost", className: "w-full" })}>
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fbefd2] text-[#7a5410]">
        <CircleAlert className="h-6 w-6" aria-hidden="true" />
      </span>
      <h1 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.035em]">
        Link could not be verified
      </h1>
      <p className="mt-2 text-sm text-muted">
        {message ?? "This verification link is invalid or has expired."}
      </p>
      <p className="mt-3 text-sm text-muted">
        Verification links expire after 24 hours and can only be used once. Sign in and request a
        new link from your account security settings.
      </p>
      <div className="mt-6 flex flex-col gap-3">
        <Link href="/account" className={buttonStyles({ size: "lg", className: "w-full" })}>
          Go to account
        </Link>
        <Link href="/login" className={buttonStyles({ variant: "ghost", className: "w-full" })}>
          Sign in
        </Link>
      </div>
    </div>
  );
}
