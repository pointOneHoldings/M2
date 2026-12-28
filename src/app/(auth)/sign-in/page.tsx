import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/next-path";
import { getCurrentUser, needsFreshSignIn } from "@/server/session";
import { CredentialsForm } from "../credentials-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, reset } = await searchParams;
  const nextPath = safeNextPath(next);
  const user = await getCurrentUser();
  if (user && !user.isGuest && !needsFreshSignIn(user)) redirect(nextPath);
  return (
    <CredentialsForm
      mode="sign-in"
      next={nextPath}
      notice={reset === "done" ? "Your new password is saved. Sign in with it." : undefined}
    />
  );
}
