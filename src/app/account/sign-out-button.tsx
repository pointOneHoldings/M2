"use client";

import { useState } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const [failed, setFailed] = useState(false);

  async function signOut() {
    const result = await authClient.signOut().catch(() => null);
    if (!result || result.error) return setFailed(true);
    // A full page load, so the last person's pages don't stay in the cache.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }

  return (
    <div className="space-y-3">
      <Button variant="outline" onClick={signOut}>
        Sign out
      </Button>
      {failed && <ErrorText>You&apos;re still signed in. Please try again.</ErrorText>}
    </div>
  );
}
