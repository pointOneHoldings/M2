"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorText } from "@/components/error-text";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

function messageFor(error: { code?: string; status: number; message?: string }) {
  if (error.code?.startsWith("USER_ALREADY_EXISTS"))
    return "This email already has an account. Sign in, or reset your password from there.";
  if (error.code === "INVALID_EMAIL_OR_PASSWORD") return "That email and password don't match.";
  if (error.status === 429) return "Too many tries. Wait a few seconds and try again.";
  return error.message ?? "Something went wrong. Please try again.";
}

export function CredentialsForm({
  mode,
  next,
  notice,
}: {
  mode: "sign-in" | "sign-up";
  next: string;
  notice?: string;
}) {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const creating = mode === "sign-up";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setPending(true);
    setError(undefined);
    try {
      const result = creating
        ? await authClient.signUp.email({
            name: String(form.get("name")),
            email,
            password,
            callbackURL: "/email-confirmed",
          })
        : await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(messageFor(result.error));
        setPending(false);
        return;
      }
      // A full page load, so nothing from before signing in stays on screen or in the cache.
      window.location.assign(next);
    } catch {
      setError("We couldn't reach the store. Check your connection and try again.");
      setPending(false);
    }
  }

  const other = creating ? "sign-in" : "sign-up";
  return (
    <form onSubmit={submit} className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">
        {creating ? "Create an account" : "Sign in"}
      </h1>
      {notice && <p role="status">{notice}</p>}
      {creating && (
        <TextField label="Name" name="name" autoComplete="name" required maxLength={100} />
      )}
      <TextField label="Email" name="email" type="email" autoComplete="email" required />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete={creating ? "new-password" : "current-password"}
        required
        {...(creating && { minLength: 10, hint: "At least 10 characters" })}
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" disabled={pending} className="w-full">
        {creating ? "Create account" : "Sign in"}
      </Button>
      <div className="flex justify-between text-sm">
        <Link
          href={`/${other}?next=${encodeURIComponent(next)}`}
          className="text-primary underline underline-offset-4"
        >
          {creating ? "I have an account" : "Create an account"}
        </Link>
        {!creating && (
          <Link href="/forgot-password" className="text-primary underline underline-offset-4">
            Forgot password?
          </Link>
        )}
      </div>
    </form>
  );
}
