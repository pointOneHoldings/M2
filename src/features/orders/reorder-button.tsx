"use client";

import { useState, useTransition } from "react";
import { TextLink } from "@/components/text-link";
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
              <TextLink href="/cart">Go to cart</TextLink>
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
