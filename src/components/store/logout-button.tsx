"use client";

import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { resetGradeClientSession } from "@/lib/grade-client-session";

export function LogoutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await apiFetch<{ loggedOut: boolean }>("/api/auth/logout", { method: "POST" });
      // End the Auth.js Google session cookie as well (a no-op for password sessions).
      await signOut({ redirect: false }).catch(() => undefined);
      return result;
    },
    onSuccess: () => {
      resetGradeClientSession();
      queryClient.clear();
      toast.success("Signed out");
      router.push("/");
      router.refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => mutation.mutate()}
      disabled={mutation.isPending}
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {mutation.isPending ? "Signing out..." : "Sign out"}
    </Button>
  );
}
