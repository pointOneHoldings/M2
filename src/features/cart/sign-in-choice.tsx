import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents, plural } from "@/lib/format";
import { continueAsGuest } from "./actions";

/** Asked once, the first time someone without an account opens their cart. */
export function SignInChoice({ lines, subtotalCents }: { lines: number; subtotalCents: number }) {
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle render={<h1 />}>How do you want to check out?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="pb-3 text-muted-foreground">
          {plural(lines, "part")} in your cart, {formatCents(subtotalCents)}. An account keeps your
          parts and orders for next time.
        </p>
        <Button className="w-full" render={<Link href="/sign-in?next=/cart" />}>
          Sign in
        </Button>
        <Button variant="outline" className="w-full" render={<Link href="/sign-up?next=/cart" />}>
          Create an account
        </Button>
        <form action={continueAsGuest}>
          <Button type="submit" variant="outline" className="w-full">
            Continue as guest
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
