import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Confirm your email" };

/** Where the link in the confirmation email ends. Better Auth adds `error` if it didn't work. */
export default async function EmailConfirmedPage({ searchParams }: PageProps<"/email-confirmed">) {
  const { error } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        {error ? "This link no longer works" : "Your email is confirmed"}
      </h1>
      <p className="mt-3 text-muted-foreground">
        {error ? "Your account still does, and you can keep using it." : "You're all set."}
      </p>
      <p className="mt-5">
        <Link href="/account" className="text-primary underline underline-offset-4">
          Go to your account
        </Link>
      </p>
    </>
  );
}
