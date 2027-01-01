"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { addQuoteToCart } from "./actions";

export function AddQuoteButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-6 space-y-2">
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await addQuoteToCart(quoteId);
            if (result.ok) router.push("/cart");
            else setError(result.message);
          })
        }
      >
        Add to cart
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
