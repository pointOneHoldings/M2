import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { KeepSignedIn } from "./keep-signed-in";
import { getCurrentUser } from "@/server/session";

export async function SiteHeader() {
  const user = await getCurrentUser();
  const signedIn = user && !user.isGuest;
  return (
    <header className="border-b border-line bg-surface">
      <nav className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 text-sm font-medium sm:px-6">
        <Link href="/" className="mr-auto text-lg font-semibold tracking-tight">
          {siteConfig.name}
        </Link>
        {user?.isAdmin && <Link href="/admin">Admin</Link>}
        <Link href="/parts">Parts</Link>
        <Link href={signedIn ? "/account" : "/sign-in"}>{signedIn ? "Account" : "Sign in"}</Link>
      </nav>
      {user && <KeepSignedIn />}
    </header>
  );
}
