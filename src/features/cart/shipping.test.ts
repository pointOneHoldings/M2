import { expect, test } from "vitest";
import { shippedPart, shippingOptions, type ShippedPart, type ShippingRate } from "./shipping";

const rate: ShippingRate = {
  id: "ground",
  rateCardId: "card",
  name: "Ground",
  carrier: "UPS",
  baseCents: 1200,
  perLbCents: 60,
  minDays: 2,
  maxDays: 5,
  maxWeightLb: 150,
  maxLengthIn: 108,
  maxLengthPlusGirthIn: 165,
  sortOrder: 0,
};

const plate = (part: Partial<ShippedPart>): ShippedPart => ({
  sizeIn: [12, 8, 0.25],
  weightLb: 6.5,
  quantity: 1,
  ...part,
});
const ship = (...parts: ShippedPart[]) => shippingOptions(parts, [rate])[0];

test("charges for the box and each started pound", () => {
  expect(ship(plate({}))).toMatchObject({ boxes: 1, priceCents: 1200 + 7 * 60 });
  expect(ship(plate({ quantity: 2 }))).toMatchObject({ boxes: 1, priceCents: 1200 + 13 * 60 });
});

test("a light but bulky part is charged by size", () => {
  // 20 × 20 × 20 in is 57.6 lb to a carrier.
  const bulky = plate({ sizeIn: [20, 20, 20], weightLb: 3 });
  expect(ship(bulky)).toMatchObject({ priceCents: 1200 + 58 * 60 });
});

test("splits a heavy order into boxes", () => {
  expect(ship(plate({ weightLb: 100, quantity: 3 }))).toMatchObject({ boxes: 3 });
  // The small parts fill the room left beside the large ones.
  const mixed = ship(plate({ weightLb: 10, quantity: 10 }), plate({ weightLb: 100, quantity: 2 }));
  expect(mixed).toMatchObject({ boxes: 2, priceCents: 2 * 1200 + 300 * 60 });
});

test.each([
  ["too long", plate({ sizeIn: [107, 2, 2] })],
  ["too big around", plate({ sizeIn: [60, 50, 1] })],
  ["one part too heavy", plate({ weightLb: 151 })],
  ["more than ten boxes", plate({ weightLb: 150, quantity: 11 })],
  ["a huge quantity", plate({ quantity: 100_000 })],
])("needs freight when %s", (_, part) => {
  expect(shippingOptions([part], [rate])).toEqual([]);
  expect(shippingOptions([plate({}), part], [rate])).toEqual([]);
});

test("weighs a DXF by its area and the chosen thickness", () => {
  const analysis = { sizeIn: [10, 10, 0], areaSqIn: 80, volumeCuIn: null } as never;
  const part = shippedPart(analysis, { thicknessIn: 0.25, densityLbPerCuIn: 0.284 }, 4);
  expect(part).toMatchObject({ sizeIn: [10, 10, 0.25], quantity: 4 });
  expect(part.weightLb).toBeCloseTo(5.68);
});
