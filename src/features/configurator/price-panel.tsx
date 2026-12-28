"use client";

import type { ReactNode } from "react";
import { ErrorText } from "@/components/ui";
import { addWeekdays } from "./ship-date";
import type { usePrice } from "./use-price";

const dollars = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

const date = (value: Date) =>
  value.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

export function PricePanel({
  live,
  hasMaterial,
  quantityText,
  onQuantity,
  onAskForQuote,
  children,
}: {
  live: ReturnType<typeof usePrice>;
  hasMaterial: boolean;
  quantityText: string;
  onQuantity: (text: string) => void;
  /** Null when that is already the main button. */
  onAskForQuote: (() => void) | null;
  /** The button that moves on. */
  children: ReactNode;
}) {
  const { price, error, current, idle, retry } = live;
  return (
    <aside
      aria-label="Price"
      className="space-y-5 rounded-lg border border-line bg-surface p-5 lg:sticky lg:top-6"
    >
      <label className="flex items-center justify-between gap-4 text-sm font-medium">
        Quantity
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          value={quantityText}
          onChange={(event) => onQuantity(event.target.value)}
          className="h-10 w-28 rounded-md border border-line px-3 text-right text-base"
        />
      </label>

      {/* Always here, so that screen readers announce what appears in it. */}
      <div aria-live="polite" aria-busy={!idle && !current}>
        {!hasMaterial ? (
          <p className="text-sm text-muted">Choose a material to see your price.</p>
        ) : idle ? (
          <p className="text-sm text-muted">
            Enter a quantity from 1 to 100,000 to see your price.
          </p>
        ) : error ? (
          <div className="space-y-2">
            <ErrorText>{error}</ErrorText>
            <button type="button" onClick={retry} className="text-sm text-accent underline">
              Try again
            </button>
          </div>
        ) : price === null ? (
          <p className="text-sm text-muted">Working out your price…</p>
        ) : (
          <div className={current ? "" : "opacity-50"}>
            {price.status === "priced" ? (
              <Priced price={price} onQuantity={onQuantity} />
            ) : (
              <ul className="space-y-2 text-sm">
                {price.issues.map((issue, index) => (
                  <li key={index}>{issue.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3">{children}</div>
      {onAskForQuote && (
        <button
          type="button"
          onClick={onAskForQuote}
          className="block w-full text-center text-sm text-accent underline"
        >
          Ask for a custom quote
        </button>
      )}
    </aside>
  );
}

function Priced({
  price,
  onQuantity,
}: {
  price: Extract<NonNullable<ReturnType<typeof usePrice>["price"]>, { status: "priced" }>;
  onQuantity: (text: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {dollars(price.unitPriceCents)}
          <span className="ml-1 text-sm font-normal text-muted">each</span>
        </p>
        <p className="mt-1 text-sm tabular-nums">
          {dollars(price.totalCents)} for {price.quantity.toLocaleString("en-US")}, before shipping
          and tax
        </p>
      </div>
      <table className="w-full text-sm tabular-nums">
        <caption className="mb-1 text-left font-medium">Price each, by quantity</caption>
        <tbody>
          {price.breaks.map((row) => (
            <tr key={row.quantity} className="border-t border-line">
              <th scope="row" className="py-1.5 text-left font-normal">
                <button
                  type="button"
                  aria-label={`Set quantity to ${row.quantity}`}
                  onClick={() => onQuantity(String(row.quantity))}
                  className="text-accent underline"
                >
                  {row.quantity.toLocaleString("en-US")}
                </button>
              </th>
              <td className="py-1.5 text-right">{dollars(row.unitPriceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-muted">
        Order today and it ships around {date(addWeekdays(new Date(), price.productionDays))}.
      </p>
    </div>
  );
}
