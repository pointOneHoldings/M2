/**
 * Parcel shipping prices.
 *
 * Carriers charge for weight or for size, whichever is more, so each part counts at the larger
 * of the two. Parts are then shared out between boxes that stay under the method's weight limit.
 */
import type { PartShipping } from "@/contracts/pricing";
import type { shippingRates } from "@/db/schema";

/** Cubic inches that UPS and FedEx bill as one pound. */
const CUBIC_INCHES_PER_LB = 139;
/** Added to each side for packing. */
const PACKING_IN = 1;
/** More boxes than this is a pallet, which needs a freight quote. */
const MAX_BOXES = 10;

export type ShippedPart = PartShipping & { quantity: number };

export type ShippingRate = typeof shippingRates.$inferSelect;

export type ShippingOption = {
  rateId: string;
  name: string;
  carrier: string;
  /** Null when a person agreed the shipping, so we don't know. */
  minDays: number | null;
  maxDays: number | null;
  boxes: number;
  priceCents: number;
};

/** Null when the parts can't go by parcel at this rate. */
function priceParcels(parts: ShippedPart[], rate: ShippingRate): ShippingOption | null {
  const units: { billedLb: number; quantity: number }[] = [];
  for (const { unitSizeIn, unitWeightLb, quantity } of parts) {
    const [length, width, height] = unitSizeIn.map((side) => side + PACKING_IN * 2);
    if (length > rate.maxLengthIn) return null;
    if (length + 2 * (width + height) > rate.maxLengthPlusGirthIn) return null;
    // Without the packing, which small parts share.
    const volume = unitSizeIn[0] * unitSizeIn[1] * unitSizeIn[2];
    const billedLb = Math.max(unitWeightLb, volume / CUBIC_INCHES_PER_LB);
    if (billedLb > rate.maxWeightLb) return null;
    units.push({ billedLb, quantity });
  }

  // Heaviest first, each into the first box with room.
  units.sort((a, b) => b.billedLb - a.billedLb);
  const boxes: number[] = [];
  for (const { billedLb, quantity } of units) {
    let left = quantity;
    for (let box = 0; left > 0; box++) {
      if (box === MAX_BOXES) return null;
      const room = rate.maxWeightLb - (boxes[box] ?? 0);
      const fits = Math.min(left, Math.floor(room / billedLb));
      boxes[box] = (boxes[box] ?? 0) + fits * billedLb;
      left -= fits;
    }
  }

  const { id: rateId, name, carrier, minDays, maxDays } = rate;
  // The small number keeps a sum like 7.000000000000001 from being billed as 8.
  const pounds = boxes.reduce((total, box) => total + Math.ceil(box - 1e-6), 0);
  const priceCents = boxes.length * rate.baseCents + pounds * rate.perLbCents;
  return { rateId, name, carrier, minDays, maxDays, boxes: boxes.length, priceCents };
}

/** The only choice when every part's shipping was agreed in a custom quote. */
export const agreedShipping = (priceCents: number): ShippingOption => ({
  rateId: "agreed",
  name: "as quoted",
  carrier: "Shipping",
  minDays: null,
  maxDays: null,
  boxes: 1,
  priceCents,
});

/** Empty when the parts need freight. */
export const shippingOptions = (parts: ShippedPart[], rates: ShippingRate[]) =>
  rates.map((rate) => priceParcels(parts, rate)).filter((option) => option !== null);
