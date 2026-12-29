import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/store/auth-forms";
import { getSessionUser } from "@/lib/auth/session";
import { isGoogleOAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create a shopGrade account for faster checkout and order tracking.",
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next =
    params.next && params.next.startsWith("/") && !params.next.startsWith("//")
      ? params.next
      : undefined;
  const user = await getSessionUser();
  if (user) redirect(next ?? "/account");

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      <RegisterForm next={next} googleEnabled={isGoogleOAuthConfigured()} />
    </div>
  );
}
