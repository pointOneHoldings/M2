"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText } from "@/components/error-text";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newPassword = String(new FormData(event.currentTarget).get("password"));
    setPending(true);
    const result = await authClient.resetPassword({ newPassword, token }).catch(() => null);
    if (result && !result.error) return router.push("/sign-in?reset=done");
    if (result?.error?.code === "INVALID_TOKEN") return router.replace("/reset-password");
    setError(result?.error?.message ?? "That didn't work. Please try again.");
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <TextField
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={10}
        hint="At least 10 characters"
        required
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" disabled={pending} className="w-full">
        Save password
      </Button>
    </form>
  );
}
