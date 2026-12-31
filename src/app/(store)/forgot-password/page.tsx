import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/store/auth-forms";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Forgot password",
  description: "Request a password reset link for your ShopGrade account.",
};

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      <ForgotPasswordForm />
    </div>
  );
}
