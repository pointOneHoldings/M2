import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import { day, money } from "@/features/admin/numbers";
import { getMyRequest } from "@/features/custom-quotes/store";
import { getCurrentUser, requireAccount } from "@/server/session";

export const metadata: Metadata = { title: "Your custom quote" };

export default async function MyQuotePage({ params }: PageProps<"/quotes/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = (await getCurrentUser()) ?? (await requireAccount(`/quotes/${id}`));
  const request = await getMyRequest(id, user.id);
  if (!request) {
    // A guest may have sent it from an account, so give them the chance to sign in.
    if (user.isGuest) await requireAccount(`/quotes/${id}`);
    notFound();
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
            <dd>{money(quote.totalCents)}, before shipping and tax</dd>
            <dt className="text-muted">Material</dt>
            <dd>{quote.chosen.material}</dd>
            {quote.chosen.services.length > 0 && (
              <>
                <dt className="text-muted">Included</dt>
                <dd>{quote.chosen.services.join(", ")}</dd>
              </>
            )}
            {quote.configuration.process === "sheet" && quote.configuration.bends && (
              <>
                <dt className="text-muted">Bends</dt>
                <dd>
                  {quote.configuration.bends
                    .map(({ angleDeg, direction }) => `${angleDeg}° ${direction}`)
                    .join(", ")}
                </dd>
              </>
            )}
            <dt className="text-muted">Made in</dt>
            <dd>
              {quote.productionDays} business {quote.productionDays === 1 ? "day" : "days"}, then
              shipping
            </dd>
            <dt className="text-muted">Price valid until</dt>
            <dd>{day(quote.expiresAt)}</dd>
          </dl>
          {quote.expired && (
            <p className="mt-6 text-sm">
              This price has expired. Reply to our email and we’ll price it again.
            </p>
          )}
        </>
      ) : request.status === "declined" ? (
        <p className="mt-4">
          We can’t make this part. We emailed the reason to {request.contactEmail}.
        </p>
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
