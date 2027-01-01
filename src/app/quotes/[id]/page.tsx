import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
        <CardHeader>
          <CardTitle render={<h1 />}>We can’t show this quote here</CardTitle>
        </CardHeader>
        <CardContent>
          <p>
            Open the link in the browser you sent the request from. If you sent it from an account,{" "}
            <Link
              href={`/sign-in?next=${encodeURIComponent(`/quotes/${id}`)}`}
              className="text-primary underline underline-offset-4"
            >
              sign in to that account
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    );
  }
  const { quote } = request;
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle render={<h1 />}>{request.partName}</CardTitle>
      </CardHeader>
      <CardContent>
        {quote ? (
          <>
            <p className="text-3xl font-semibold tabular-nums">
              {money(quote.unitPriceCents)}
              <span className="text-base font-normal text-muted-foreground"> each</span>
            </p>
            <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Quantity</dt>
              <dd>{quote.quantity}</dd>
              <dt className="text-muted-foreground">Total</dt>
              <dd>{money(quote.totalCents)}, before shipping and any tax</dd>
              <dt className="text-muted-foreground">Shipping</dt>
              <dd>
                {quote.shippingCents === null ? "Added at checkout" : money(quote.shippingCents)}
              </dd>
              <dt className="text-muted-foreground">Included</dt>
              <dd className="whitespace-pre-wrap">{quote.included}</dd>
              <dt className="text-muted-foreground">Made in</dt>
              <dd>
                {quote.productionDays} business {quote.productionDays === 1 ? "day" : "days"}, then
                shipping
              </dd>
              <dt className="text-muted-foreground">Price valid until</dt>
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
            <p>We aren’t able to quote this part.</p>
            <p className="mt-4 text-sm whitespace-pre-wrap">{request.reply}</p>
          </>
        ) : (
          <>
            <p>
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
            <p className="mt-6 text-sm text-muted-foreground">Sent {day(request.createdAt)}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
