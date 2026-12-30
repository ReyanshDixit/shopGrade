"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button, buttonStyles } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { apiFetch } from "@/lib/api-client";

interface AuthResponse {
  user: { id: string; name: string; email: string; role: "CUSTOMER" | "SELLER" | "ADMIN" };
  mergedCart: boolean;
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

function GoogleButton({ next, label }: { next?: string; label: string }) {
  const href = `/api/auth/oauth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <a href={href} className={buttonStyles({ variant: "secondary", className: "w-full" })}>
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
        <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.7-.2-2.5H12v4.8h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.9z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.9-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z" />
        <path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10 0 12s.4 3.8 1.2 5.4l4-3.1z" />
        <path fill="#EA4335" d="M12 4.7c1.8 0 3.4.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c.9-2.9 3.6-5 6.8-5z" />
      </svg>
      {label}
    </a>
  );
}

export function LoginForm({ next, googleEnabled }: { next?: string; googleEnabled: boolean }) {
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
      {error ? (
        <div role="alert" className="mt-5 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm font-medium text-berry">
          {error}
        </div>
      ) : null}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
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
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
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
      queryClient.setQueryData(["me"], data.user);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      toast.success("Account created");
      router.push(destinationFor(data.user, next));
      router.refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 10 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      setError("Password must be at least 10 characters with uppercase, lowercase and a number.");
      return;
    }
    mutation.mutate();
  }

  return (
    <div className="rounded-[32px] bg-white p-6 shadow-card sm:p-8">
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em]">Create your account</h1>
      <p className="mt-2 text-sm text-muted">
        One account for faster checkout, order tracking, and your saved cart.
      </p>
      {error ? (
        <div role="alert" className="mt-5 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm font-medium text-berry">
          {error}
        </div>
      ) : null}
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
          hint="At least 10 characters with uppercase, lowercase and a number."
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
