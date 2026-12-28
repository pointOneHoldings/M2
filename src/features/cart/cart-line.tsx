"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, ErrorText } from "@/components/ui";
import { formatCents, formatSize } from "@/lib/format";
import { removeFromCart, setCartQuantity } from "./actions";
import { PartPicture } from "./part-picture";

/** Only what the page shows. The server's line has more in it. */
export type CartLineView = {
  itemId: string;
  partId: string;
  partName: string;
  description: string;
  sizeIn: readonly number[];
  svgUrl: string | null;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  isCustom: boolean;
  /** Set when the shipping was agreed with the price. */
  agreedShippingCents: number | null;
  expired: boolean;
};

export function CartLine({ line }: { line: CartLineView }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { itemId, partName, quantity, isCustom, expired } = line;

  const reprice = (wanted: number, input?: HTMLInputElement) =>
    startTransition(async () => {
      const result = await setCartQuantity(itemId, wanted);
      setError(result.ok ? null : result.message);
      if (!result.ok && input) input.value = String(quantity);
    });

  return (
    <li className={`flex gap-4 py-5 ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
      <PartPicture url={line.svgUrl} name={partName} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex justify-between gap-4">
          <h2 className="truncate font-medium" title={partName}>
            {partName}
          </h2>
          <p className="font-medium tabular-nums">{formatCents(line.totalCents)}</p>
        </div>
        <p className="text-sm wrap-anywhere whitespace-pre-line text-muted">{line.description}</p>
        <p className="text-sm text-muted">{formatSize(line.sizeIn)}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-sm">
          {isCustom ? (
            <span>
              Quantity {quantity.toLocaleString("en-US")}, custom quote
              {line.agreedShippingCents !== null &&
                `, shipping ${formatCents(line.agreedShippingCents)}`}
            </span>
          ) : (
            <label className="flex items-center gap-2">
              Quantity
              <input
                key={quantity} // Shows a number that was changed elsewhere, such as another tab.
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                defaultValue={quantity}
                readOnly={pending}
                className="h-9 w-24 rounded-md border border-line bg-surface px-2 text-base tabular-nums"
                onBlur={(event) => {
                  const wanted = Number(event.target.value);
                  if (wanted !== quantity) reprice(wanted, event.target);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
            </label>
          )}
          <span className="text-muted tabular-nums">{formatCents(line.unitPriceCents)} each</span>
          <span className="ml-auto flex gap-4">
            {!isCustom && (
              <Link
                href={`/parts/${line.partId}?quantity=${quantity}&item=${itemId}`}
                className="-my-2 py-2 text-accent underline"
                aria-label={`Edit ${partName}`}
              >
                Edit
              </Link>
            )}
            <button
              type="button"
              className="-my-2 py-2 text-accent underline"
              aria-label={`Remove ${partName}`}
              onClick={() => startTransition(() => removeFromCart(itemId))}
            >
              Remove
            </button>
          </span>
        </div>
        {expired && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <ErrorText>
              {isCustom ? "This price is no longer on offer." : "This price has expired."}
              {isCustom && " Remove it, then use the link in our latest email or ask us again."}
            </ErrorText>
            {!isCustom && (
              <Button
                variant="secondary"
                className="h-9!"
                disabled={pending}
                onClick={() => reprice(quantity)}
              >
                Update price
              </Button>
            )}
          </div>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </li>
  );
}
