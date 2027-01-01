"use client";

import type { ReactNode } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableRow,
} from "@/components/ui/table";
import { addBusinessDays } from "@/lib/business-days";
import { formatCents } from "@/lib/format";
import type { usePrice } from "./use-price";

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
    <Card render={<aside />} aria-label="Price" className="gap-5 px-5 py-5 lg:sticky lg:top-6">
      <Field orientation="horizontal" className="justify-between gap-4">
        <FieldLabel>Quantity</FieldLabel>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          value={quantityText}
          onChange={(event) => onQuantity(event.target.value)}
          className="w-28 text-right"
        />
      </Field>

      {/* Always here, so that screen readers announce what appears in it. */}
      <div aria-live="polite" aria-busy={!idle && !current}>
        {!hasMaterial ? (
          <p className="text-sm text-muted-foreground">Choose a material to see your price.</p>
        ) : idle ? (
          <p className="text-sm text-muted-foreground">
            Enter a quantity from 1 to 100,000 to see your price.
          </p>
        ) : error ? (
          <div className="space-y-2">
            <ErrorText>{error}</ErrorText>
            <Button variant="link" size="inline" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : price === null ? (
          <p className="text-sm text-muted-foreground">Working out your price…</p>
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
        <Button variant="link" size="inline" onClick={onAskForQuote}>
          Ask for a custom quote
        </Button>
      )}
    </Card>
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
          {formatCents(price.unitPriceCents)}
          <span className="ml-1 text-sm font-normal text-muted-foreground">each</span>
        </p>
        <p className="mt-1 text-sm tabular-nums">
          {formatCents(price.totalCents)} for {price.quantity.toLocaleString("en-US")}, before
          shipping and tax
        </p>
      </div>
      <Table className="tabular-nums">
        <TableCaption>Price each, by quantity</TableCaption>
        <TableBody>
          {price.breaks.map((row) => (
            <TableRow key={row.quantity}>
              <TableHead scope="row">
                <Button
                  variant="link"
                  size="inline"
                  aria-label={`Set quantity to ${row.quantity}`}
                  onClick={() => onQuantity(String(row.quantity))}
                >
                  {row.quantity.toLocaleString("en-US")}
                </Button>
              </TableHead>
              <TableCell className="pr-0 text-right">{formatCents(row.unitPriceCents)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-sm text-muted-foreground">
        Order today and it ships around {date(addBusinessDays(new Date(), price.productionDays))}.
      </p>
    </div>
  );
}
