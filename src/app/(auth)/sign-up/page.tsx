import type { Metadata } from "next";
import { safeNextPath } from "@/lib/next-path";
import { CredentialsForm } from "../credentials-form";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next } = await searchParams;
  return <CredentialsForm mode="sign-up" next={safeNextPath(next)} />;
}
