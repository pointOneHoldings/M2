/**
 * Parcel shipping prices.
 *
 * Carriers charge for weight or for size, whichever is more, so each part counts at the larger
 * of the two. Parts are then shared out between boxes that stay under the method's weight limit.
 */
import type { PartAnalysis } from "@/contracts/cad";
import type { shippingRates } from "@/db/schema";

/** Cubic inches that UPS and FedEx bill as one pound. */
const CUBIC_INCHES_PER_LB = 139;
/** Added to each side for packing. */
const PACKING_IN = 1;
/** More boxes than this is a pallet, which needs a freight quote. */
const MAX_BOXES = 10;

export type ShippedPart = {
  /** Largest first. */
  sizeIn: [number, number, number];
  weightLb: number;
  quantity: number;
};

export type ShippingRate = typeof shippingRates.$inferSelect;

export type ShippingOption = {
  rateId: string;
  name: string;
  carrier: string;
  minDays: number;
  maxDays: number;
  boxes: number;
  priceCents: number;
};

/** Size and weight of one part. `thicknessIn` fills in for a DXF, which has none. */
export function shippedPart(
  analysis: PartAnalysis,
  stock: { thicknessIn: number; densityLbPerCuIn: number },
  quantity: number,
): ShippedPart {
  const [length, width, height] = analysis.sizeIn;
  const sizeIn: ShippedPart["sizeIn"] = [length, width, height || stock.thicknessIn];
  const volume =
    analysis.volumeCuIn ??
    (analysis.areaSqIn && analysis.areaSqIn * stock.thicknessIn) ??
    // Nothing was measured, so count it as solid: too heavy is safer than too light.
    sizeIn[0] * sizeIn[1] * sizeIn[2];
  return { sizeIn, weightLb: volume * stock.densityLbPerCuIn, quantity };
}

/** Null when the parts can't go by parcel at this rate. */
function priceParcels(parts: ShippedPart[], rate: ShippingRate): ShippingOption | null {
  const units: { billedLb: number; quantity: number }[] = [];
  for (const { sizeIn, weightLb, quantity } of parts) {
    const [length, width, height] = sizeIn.map((side) => side + PACKING_IN * 2);
    if (length > rate.maxLengthIn) return null;
    if (length + 2 * (width + height) > rate.maxLengthPlusGirthIn) return null;
    const billedLb = Math.max(weightLb, (sizeIn[0] * sizeIn[1] * sizeIn[2]) / CUBIC_INCHES_PER_LB);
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
  const pounds = boxes.reduce((total, box) => total + Math.ceil(box), 0);
  const priceCents = boxes.length * rate.baseCents + pounds * rate.perLbCents;
  return { rateId, name, carrier, minDays, maxDays, boxes: boxes.length, priceCents };
}

/** Empty when the parts need freight. */
export const shippingOptions = (parts: ShippedPart[], rates: ShippingRate[]) =>
  rates.map((rate) => priceParcels(parts, rate)).filter((option) => option !== null);
