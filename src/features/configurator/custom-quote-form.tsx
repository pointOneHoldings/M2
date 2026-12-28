"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, buttonClass, Card, ErrorText, Field } from "@/components/ui";
import type { PartConfiguration } from "@/contracts/configuration";
import type { PartOptions } from "@/contracts/pricing";
import type { QuoteRequestSummary } from "@/features/custom-quotes";
import { requestCustomQuote } from "@/features/custom-quotes/request-action";
import { messageOf } from "@/features/parts/client";
import { StockSelect } from "./option-steps";
import { STEP_HEADING } from "./step-bar";

export function CustomQuoteForm({
  partId,
  options = null,
  initialStockId = null,
  configurationFor = () => null,
  extrasFor = () => "",
  quantity,
  reasons,
  contact,
  request,
  onBack,
}: {
  partId: string;
  /** What the material can be picked from. Null for a file we couldn't read. */
  options?: PartOptions | null;
  initialStockId?: string | null;
  /** The customer's other choices, with this material. */
  configurationFor?: (stockId: string | null) => PartConfiguration | null;
  /** The choices that configuration can't hold, in words. */
  extrasFor?: (stockId: string | null) => string;
  quantity: number;
  /** Why there's no instant price. Empty when there could be one. */
  reasons: string[];
  contact: { name: string; email: string };
  /** The one already sent for this part, if any. */
  request: QuoteRequestSummary | null;
  /** Null when an instant price isn't possible, so there is nothing to go back to. */
  onBack: (() => void) | null;
}) {
  const router = useRouter();
  // Its own, so naming a material we can't price doesn't disturb the instant price.
  const [stockId, setStockId] = useState(initialStockId);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const extras = extrasFor(stockId);
  const canPickMaterial = options !== null && options.materials.length > 0;

  function send(form: FormData) {
    setError(undefined);
    const text = (name: string) => String(form.get(name));
    startTransition(async () => {
      try {
        const result = await requestCustomQuote({
          partId,
          configuration: configurationFor(stockId),
          quantity: Number(text("quantity")),
          contactName: text("name"),
          contactEmail: text("email"),
          message: [extras, text("message")].filter(Boolean).join("\n\n"),
        });
        if ("error" in result) setError(result.error);
        else router.push(`/quotes/${result.requestId}`);
      } catch {
        // Keep what they typed on screen.
        setError(messageOf(null));
      }
    });
  }

  return (
    <Card className="space-y-5">
      <div>
        <h2
          id={STEP_HEADING}
          tabIndex={-1}
          className="text-xl outline-none font-semibold tracking-tight"
        >
          Get a custom quote
        </h2>
        <p className="mt-1 text-sm text-muted">
          We&apos;ll look at your part and email you a price.
        </p>
      </div>
      {reasons.length > 0 && (
        <ul className="space-y-1 rounded-md bg-background p-4 text-sm">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {request?.status === "answered" && (
        <p className="text-sm">
          We&apos;ve priced this part for you before.{" "}
          <Link href={`/quotes/${request.id}`} className="text-accent underline">
            See that quote
          </Link>
          , or ask for another below.
        </p>
      )}
      {request?.status === "waiting" ? (
        <div className="space-y-4">
          <p>You&apos;ve already asked us about this part.</p>
          <Link href={`/quotes/${request.id}`} className={buttonClass()}>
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
          {canPickMaterial && (
            <div>
              <StockSelect options={options} stockId={stockId} onChange={setStockId} />
              {extras && (
                <p className="mt-1.5 text-sm text-muted">Sent with your request: {extras}.</p>
              )}
            </div>
          )}
          <label className="block text-sm font-medium">
            What should we know?
            <textarea
              name="message"
              rows={4}
              maxLength={2000}
              placeholder={
                canPickMaterial
                  ? "Finish, deadline, or what the part is for"
                  : "Material, thickness, finish, deadline, or what the part is for"
              }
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
