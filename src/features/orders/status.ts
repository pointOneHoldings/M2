import type { orderStatus, ShippingChoice } from "@/db/schema";

export type OrderStatus = (typeof orderStatus.enumValues)[number];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: "Waiting for payment",
  in_review: "Being checked",
  paid: "Order placed",
  in_production: "In production",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

/** Such as `UPS Ground`. */
export const shippingName = ({ carrier, name }: Pick<ShippingChoice, "carrier" | "name">) =>
  `${carrier} ${name}`;

/** The customer's progress bar. The carrier's page takes over after shipping. */
export const STAGES = ["paid", "in_production", "shipped"] as const;

/** How far along the bar an order is. */
export const stageOf = (status: OrderStatus) =>
  status === "delivered"
    ? STAGES.length - 1
    : Math.max(0, (STAGES as readonly OrderStatus[]).indexOf(status));

const TRACKING_PAGES: Record<string, string> = {
  UPS: "https://www.ups.com/track?tracknum=",
  FedEx: "https://www.fedex.com/fedextrack/?trknbr=",
  USPS: "https://tools.usps.com/go/TrackConfirmAction?tLabels=",
};
export const CARRIERS = [...Object.keys(TRACKING_PAGES), "Other"];

export const trackingUrl = (carrier: string, number: string) =>
  Object.hasOwn(TRACKING_PAGES, carrier)
    ? TRACKING_PAGES[carrier] + encodeURIComponent(number)
    : null;
