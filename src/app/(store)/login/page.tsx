import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/store/auth-forms";
import { getSessionUser } from "@/lib/auth/session";
import { isGoogleOAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to ShopGrade to check out faster and track your orders.",
};

const ERROR_MESSAGES: Record<string, string> = {
  oauth_unavailable: "Google sign-in is not available right now. Use email and password instead.",
  oauth_cancelled: "Google sign-in was cancelled. You can try again or use your email.",
  oauth_state: "That sign-in link expired or could not be verified. Please try again.",
  oauth_failed: "We could not complete Google sign-in. Please try again or use your email.",
  AccessDenied: "Google sign-in was denied or the Google email is not verified. Try another account or use your email.",
  OAuthAccountNotLinked: "This email is already registered. Sign in with your email and password, or use the same Google account.",
  OAuthCallback: "We could not verify the Google sign-in response. Please try again.",
  OAuthCallbackError: "We could not verify the Google sign-in response. Please try again.",
  Configuration: "Google sign-in is not configured correctly on this deployment.",
  Verification: "That sign-in link expired. Please try again.",
  google_unverified: "Your Google email must be verified before signing in with Google.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; reset?: string }>;
}) {
  const params = await searchParams;
  const next =
    params.next && params.next.startsWith("/") && !params.next.startsWith("//")
      ? params.next
      : undefined;
  const user = await getSessionUser();
  if (user) redirect(next ?? (user.role === "ADMIN" ? "/admin" : "/account"));
  const error = params.error ? ERROR_MESSAGES[params.error] : undefined;
  const notice =
    params.reset === "1"
      ? "Your password has been updated. Sign in with your new password."
      : undefined;

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-2xl bg-[#fbefd2] px-4 py-3 text-sm font-medium text-[#6d4a0d]"
        >
          {error}
        </div>
      ) : null}
      <LoginForm next={next} googleEnabled={isGoogleOAuthConfigured()} notice={notice} />
    </div>
  );
}
