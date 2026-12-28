import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";
import { requireAccount } from "@/server/session";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireAccount("/account");
  return (
    <Card className="max-w-xl">
      <h1 className="text-2xl font-semibold tracking-tight">{user.name}</h1>
      <p className="mt-1 mb-6 text-muted">{user.email}</p>
      <div className="flex gap-3">
        <Link href="/orders" className={buttonClass()}>
          Orders
        </Link>
        <SignOutButton />
      </div>
    </Card>
  );
}
