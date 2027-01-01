import type { Metadata } from "next";
import { TextLink } from "@/components/text-link";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  if (typeof token === "string") return <ResetForm token={token} />;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">This link has expired</h1>
      <p className="mt-3">
        <TextLink href="/forgot-password">Send a new link</TextLink>
      </p>
    </>
  );
}
