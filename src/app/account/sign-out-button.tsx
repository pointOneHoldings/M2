"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ErrorText } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  async function signOut() {
    const result = await authClient.signOut().catch(() => null);
    if (!result || result.error) return setFailed(true);
    router.push("/");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <Button variant="secondary" onClick={signOut}>
        Sign out
      </Button>
      {failed && <ErrorText>You&apos;re still signed in. Please try again.</ErrorText>}
    </div>
  );
}
