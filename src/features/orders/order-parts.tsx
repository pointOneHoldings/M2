/** Pieces shown to both the customer and the admin. */
import { Card, CardContent } from "@/components/ui/card";
import type { Address } from "@/contracts/address";
import { PartPicture } from "@/features/cart";
import { formatCents, formatDate } from "@/lib/format";
import type { OrderDetails } from "./queries";
import { shippingName, trackingUrl } from "./status";

export function AddressLines({ address }: { address: Address }) {
  const { name, company, line1, line2, city, state, postalCode, phone } = address;
  return (
    <address className="text-sm not-italic">
      {[name, company, line1, line2, `${city}, ${state} ${postalCode}`, phone]
        .filter(Boolean)
        .map((line, index) => (
          <span key={index} className="block">
            {line}
          </span>
        ))}
    </address>
  );
}

export function OrderItems({ items }: { items: OrderDetails["items"] }) {
  return (
    <ul className="divide-y">
      {items.map((item) => (
        <li key={item.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
          <PartPicture url={item.svgUrl} name={item.partName} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="text-base font-medium">{item.partName}</p>
            <p className="whitespace-pre-line text-muted-foreground">{item.description}</p>
            <p className="tabular-nums">
              {item.quantity.toLocaleString("en-US")} at {formatCents(item.unitPriceCents)}
            </p>
          </div>
          <p className="font-medium tabular-nums">{formatCents(item.totalCents)}</p>
        </li>
      ))}
    </ul>
  );
}

export function OrderSummaryCard({ order }: Pick<OrderDetails, "order">) {
  return (
    <Card>
      <CardContent className="space-y-5">
        <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm tabular-nums">
          <dt>Parts</dt>
          <dd className="text-right">{formatCents(order.subtotalCents)}</dd>
          <dt>Shipping</dt>
          <dd className="text-right">{formatCents(order.shippingCents)}</dd>
          <dt>Tax</dt>
          <dd className="text-right">{formatCents(order.taxCents)}</dd>
          <dt className="pt-1.5 text-base font-semibold">Total</dt>
          <dd className="pt-1.5 text-right text-base font-semibold">
            {formatCents(order.totalCents)}
          </dd>
        </dl>
        <div>
          <h2 className="mb-1 text-sm font-medium">Ship to</h2>
          <AddressLines address={order.shippingAddress} />
          <p className="mt-1 text-sm text-muted-foreground">{shippingName(order.shipping)}</p>
        </div>
        {order.poNumber && (
          <div className="text-sm">
            <h2 className="font-medium">PO number</h2>
            {order.poNumber}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function Shipments({
  shipments,
  after,
}: Pick<OrderDetails, "shipments"> & { after?: (shipmentId: string) => React.ReactNode }) {
  return (
    <ul className="space-y-1 text-sm">
      {shipments.map(({ id, carrier, trackingNumber, shippedAt }) => {
        const url = trackingUrl(carrier, trackingNumber);
        return (
          <li key={id}>
            {carrier}{" "}
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline underline-offset-4"
              >
                {trackingNumber}
              </a>
            ) : (
              trackingNumber
            )}
            <span className="text-muted-foreground">, shipped {formatDate(shippedAt)}</span>{" "}
            {after?.(id)}
          </li>
        );
      })}
    </ul>
  );
}
