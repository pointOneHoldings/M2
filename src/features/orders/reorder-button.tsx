"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/format";
import { reorder, type ReorderResult } from "./actions";

export function ReorderButton({ orderId }: { orderId: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ReorderResult | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => startTransition(async () => setResult(await reorder(orderId)))}
      >
        Order again
      </Button>
      {result && (
        <div role="status" className="space-y-1 text-sm">
          {result.added > 0 && (
            <p>
              Added {plural(result.added, "part")} at today&apos;s prices.{" "}
              <Link href="/cart" className="text-primary underline underline-offset-4">
                Go to cart
              </Link>
            </p>
          )}
          {result.skipped.map(({ partName, reason }, index) => (
            <p key={index} className="text-destructive">
              {partName} wasn&apos;t added. {reason}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
