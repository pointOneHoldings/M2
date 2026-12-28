import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/next-path";
import { getCurrentUser } from "@/server/session";
import { CredentialsForm } from "../credentials-form";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(next);
  const user = await getCurrentUser();
  if (user && !user.isGuest) redirect(nextPath);
  return <CredentialsForm mode="sign-up" next={nextPath} />;
}
