import type { Metadata } from "next";
import { VerifyEmailForm } from "@/components/store/auth-forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verify email",
  description: "Confirm your email address for your ShopGrade account.",
  robots: { index: false, follow: false },
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" && params.token.length > 0 ? params.token : undefined;
  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      <VerifyEmailForm token={token} />
    </div>
  );
}
