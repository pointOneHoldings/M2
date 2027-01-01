"use client";

import { useState } from "react";
import { ErrorText } from "@/components/error-text";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export default function ForgotPasswordPage() {
  const [state, setState] = useState<"idle" | "pending" | "sent" | "failed">("idle");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setState("pending");
    const result = await authClient
      .requestPasswordReset({ email, redirectTo: "/reset-password" })
      .catch(() => null);
    setState(result && !result.error ? "sent" : "failed");
  }

  if (state === "sent")
    return (
      <div role="status">
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-3 text-muted-foreground">
          If that address has an account, we sent it a link to choose a new password.
        </p>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <TextField label="Email" name="email" type="email" autoComplete="email" required />
      {state === "failed" && <ErrorText>That didn&apos;t work. Please try again.</ErrorText>}
      <Button type="submit" disabled={state === "pending"} className="w-full">
        Send reset link
      </Button>
    </form>
  );
}
