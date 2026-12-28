import type { Metadata } from "next";
import { safeNextPath } from "@/lib/next-path";
import { CredentialsForm } from "../credentials-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next } = await searchParams;
  return <CredentialsForm mode="sign-in" next={safeNextPath(next)} />;
}
