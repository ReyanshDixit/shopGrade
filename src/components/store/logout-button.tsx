"use client";

import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";

export function LogoutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => apiFetch<{ loggedOut: boolean }>("/api/auth/logout", { method: "POST" }),
    onSuccess: () => {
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
