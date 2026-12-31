import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/store/auth-forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Choose a new password for your ShopGrade account.",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" && params.token.length > 0 ? params.token : undefined;
  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      <ResetPasswordForm token={token} />
    </div>
  );
}
