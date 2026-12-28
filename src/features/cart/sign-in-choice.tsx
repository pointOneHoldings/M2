import Link from "next/link";
import { Button, buttonClass, Card } from "@/components/ui";
import { formatCents, plural } from "@/lib/format";
import { continueAsGuest } from "./actions";

/** Asked once, the first time someone without an account opens their cart. */
export function SignInChoice({ lines, subtotalCents }: { lines: number; subtotalCents: number }) {
  return (
    <Card className="mx-auto max-w-md space-y-3">
      <h1 className="text-2xl font-semibold tracking-tight">How do you want to check out?</h1>
      <p className="pb-3 text-muted">
        {plural(lines, "part")} in your cart, {formatCents(subtotalCents)}. An account keeps your
        parts and orders for next time.
      </p>
      <Link href="/sign-in?next=/cart" className={`${buttonClass()} w-full`}>
        Sign in
      </Link>
      <Link href="/sign-up?next=/cart" className={`${buttonClass("secondary")} w-full`}>
        Create an account
      </Link>
      <form action={continueAsGuest}>
        <Button type="submit" variant="secondary" className="w-full">
          Continue as guest
        </Button>
      </form>
    </Card>
  );
}
