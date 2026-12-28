"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, buttonClass, Card, ErrorText, Field } from "@/components/ui";
import type { PartConfiguration } from "@/contracts/configuration";
import { blockingWarnings, type ReadyPart } from "@/features/parts/part";
import { requestCustomQuote } from "./actions";

export function CustomQuoteForm({
  part,
  configuration,
  quantity,
  reasons,
  contact,
  openRequestId,
  onBack,
}: {
  part: ReadyPart;
  configuration: PartConfiguration | null;
  quantity: number;
  /** Why there's no instant price, beyond what the file itself says. */
  reasons: string[];
  contact: { name: string; email: string };
  openRequestId: string | null;
  /** Null when an instant price isn't possible, so there is nothing to go back to. */
  onBack: (() => void) | null;
}) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const why = [...blockingWarnings(part.analysis).map((warning) => warning.message), ...reasons];

  function send(form: FormData) {
    setError(undefined);
    const text = (name: string) => String(form.get(name));
    startTransition(async () => {
      const result = await requestCustomQuote({
        partId: part.id,
        configuration,
        quantity: Number(text("quantity")),
        contactName: text("name"),
        contactEmail: text("email"),
        message: text("message"),
      });
      if (result?.error) setError(result.error);
    });
  }

  return (
    <Card className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Get a custom quote</h2>
        <p className="mt-1 text-sm text-muted">
          We&apos;ll look at your part and email you a price.
        </p>
      </div>
      {why.length > 0 && (
        <ul className="space-y-1 rounded-md bg-background p-4 text-sm">
          {why.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {openRequestId ? (
        <div className="space-y-4">
          <p>You&apos;ve already asked us about this part.</p>
          <Link href={`/quotes/${openRequestId}`} className={buttonClass()}>
            See your request
          </Link>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            // Not `action`: that would clear the form when something needs fixing.
            event.preventDefault();
            send(new FormData(event.currentTarget));
          }}
        >
          <Field
            label="Name"
            name="name"
            autoComplete="name"
            defaultValue={contact.name}
            required
            maxLength={100}
          />
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={contact.email}
            required
            maxLength={200}
          />
          <Field
            label="Quantity"
            name="quantity"
            type="number"
            min={1}
            max={100000}
            defaultValue={quantity}
            required
          />
          <label className="block text-sm font-medium">
            What should we know?
            <textarea
              name="message"
              rows={4}
              maxLength={2000}
              placeholder="Material, finish, deadline, or what the part is for"
              className="mt-1.5 block w-full rounded-md border border-line bg-surface p-3 text-base font-normal"
            />
          </label>
          {error && <ErrorText>{error}</ErrorText>}
          <Button type="submit" disabled={pending}>
            Send request
          </Button>
        </form>
      )}
      {onBack && (
        <button type="button" onClick={onBack} className="text-sm text-accent underline">
          Back to instant pricing
        </button>
      )}
    </Card>
  );
}
