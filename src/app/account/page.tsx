import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAccount } from "@/server/session";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireAccount("/account");
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle render={<h1 />}>{user.name}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-6 text-muted-foreground">{user.email}</p>
        <div className="flex gap-3">
          <Button render={<Link href="/orders" />}>Orders</Button>
          <SignOutButton />
        </div>
      </CardContent>
    </Card>
  );
}
