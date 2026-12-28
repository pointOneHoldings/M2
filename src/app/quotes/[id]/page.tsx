import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import { AddQuoteButton } from "@/features/cart/add-quote-button";
import { day, money } from "@/features/admin/numbers";
import { getMyRequest } from "@/features/custom-quotes/store";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Your custom quote" };

export default async function MyQuotePage({ params }: PageProps<"/quotes/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  const request = user && (await getMyRequest(id, user.id));
  // Says nothing about whether the request exists.
  if (!request) {
    return (
      <Card className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight">We can’t show this quote here</h1>
        <p className="mt-4">
          Open the link in the browser you sent the request from. If you sent it from an account,{" "}
          <Link
            href={`/sign-in?next=${encodeURIComponent(`/quotes/${id}`)}`}
            className="text-accent underline"
          >
            sign in to that account
          </Link>
          .
        </p>
      </Card>
    );
  }
  const { quote } = request;
  return (
    <Card className="max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight">{request.partName}</h1>
      {quote ? (
        <>
          <p className="mt-4 text-3xl font-semibold tabular-nums">
            {money(quote.unitPriceCents)}
            <span className="text-base font-normal text-muted"> each</span>
          </p>
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
            <dt className="text-muted">Quantity</dt>
            <dd>{quote.quantity}</dd>
            <dt className="text-muted">Total</dt>
            <dd>{money(quote.totalCents)}, before shipping and any tax</dd>
            <dt className="text-muted">Shipping</dt>
            <dd>
              {quote.shippingCents === null ? "Added at checkout" : money(quote.shippingCents)}
            </dd>
            <dt className="text-muted">Included</dt>
            <dd className="whitespace-pre-wrap">{quote.included}</dd>
            <dt className="text-muted">Made in</dt>
            <dd>
              {quote.productionDays} business {quote.productionDays === 1 ? "day" : "days"}, then
              shipping
            </dd>
            <dt className="text-muted">Price valid until</dt>
            <dd>{day(quote.expiresAt)}</dd>
          </dl>
          {request.reply && <p className="mt-6 text-sm whitespace-pre-wrap">{request.reply}</p>}
          {quote.expired ? (
            <p className="mt-6 text-sm">
              This price has expired. Reply to our email and we’ll price it again.
            </p>
          ) : (
            <AddQuoteButton quoteId={quote.id} />
          )}
        </>
      ) : request.status === "declined" ? (
        <>
          <p className="mt-4">We aren’t able to quote this part.</p>
          <p className="mt-4 text-sm whitespace-pre-wrap">{request.reply}</p>
        </>
      ) : (
        <>
          <p className="mt-4">
            We have your request for {request.quantity}. A person is working out the price, and
            we’ll email it to {request.contactEmail}.
          </p>
          {request.reasons.length > 0 && (
            <>
              <h2 className="mt-6 text-sm font-semibold">Why this needs a person</h2>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {request.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-6 text-sm text-muted">Sent {day(request.createdAt)}</p>
        </>
      )}
    </Card>
  );
}
