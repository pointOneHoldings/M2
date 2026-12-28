import { expect, test } from "vitest";
import { partAnalysisSchema, type PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import bent from "../../../contracts/cad-reader/examples/response.bent-step.json";
import flat from "../../../contracts/cad-reader/examples/response.flat-dxf.json";
import tube from "../../../contracts/cad-reader/examples/response.tube-step.json";
import unsupported from "../../../contracts/cad-reader/examples/response.unsupported-step.json";
import type { Catalog, SheetOffer, TubeOffer } from "./catalog";
import { checkStock } from "./rules";
import { discountFor, estimate, evaluate, sellingPriceCents } from "./engine";

const QUARTER = "00000000-0000-4000-8000-000000000001";
const EIGHTH = "00000000-0000-4000-8000-000000000002";
const SQUARE_2 = "00000000-0000-4000-8000-000000000003";

const material: SheetOffer["material"] = {
  id: "steel",
  category: "Steel",
  name: "Mild steel",
  grade: "A36",
  description: "",
  densityLbPerCuIn: 0.284,
  active: true,
  sortOrder: 0,
};

const sheet = (id: string, thicknessIn: number, rate: Partial<SheetOffer["rate"]>): SheetOffer => ({
  process: "sheet",
  material,
  stock: { id, materialId: "steel", thicknessIn, label: `${thicknessIn} in`, active: true },
  rate: {
    rateCardId: "card",
    sheetStockId: id,
    materialPerSqFt: 7.15,
    cutPerIn: 0.03,
    cutStart: 0.1,
    setup: 15,
    bendEach: 2,
    bendSetup: 10,
    maxLengthIn: 154,
    maxWidthIn: 70,
    minLengthIn: 1,
    minWidthIn: 0.375,
    minHoleIn: 0.125,
    maxBendLengthIn: 120,
    maxBendAngleDeg: 135,
    maxBendRadiusIn: 1,
    minFlangeIn: 0.5,
    minCutoutToBendIn: 0.4,
    ...rate,
  },
});

const tubeOffer = (rate: Partial<TubeOffer["rate"]> = {}): TubeOffer => ({
  process: "tube",
  material,
  stock: {
    id: SQUARE_2,
    materialId: "steel",
    profile: "square",
    widthIn: 2,
    heightIn: 2,
    wallIn: 0.12,
    label: "2 × 2 in",
    active: true,
  },
  rate: {
    rateCardId: "card",
    tubeStockId: SQUARE_2,
    materialPerFt: 4,
    cutPerIn: 0.02,
    cutStart: 0.1,
    setup: 20,
    maxLengthIn: 240,
    minLengthIn: 2,
    minHoleIn: 0.12,
    ...rate,
  },
});

function catalog({
  card = {},
  sheets = [sheet(QUARTER, 0.25, {}), sheet(EIGHTH, 0.12, {})],
  tubes = [tubeOffer()],
}: {
  card?: Partial<Catalog["card"]>;
  sheets?: SheetOffer[];
  tubes?: TubeOffer[];
} = {}): Catalog {
  return {
    card: {
      id: "card",
      note: "",
      placeholder: false,
      quantityBreaks: [1, 2, 10, 50, 100, 1000],
      activeFrom: new Date(),
      margin: 0.3,
      wasteFactor: 1.38,
      minOrderCents: 0,
      reviewOrderCents: null,
      quantityDiscounts: [],
      productionDays: 5,
      quoteValidDays: 30,
      createdBy: null,
      createdAt: new Date(),
      ...card,
    },
    sheets,
    tubes,
    services: [
      {
        service: {
          id: "coat",
          kind: "finish",
          name: "Powder coat",
          description: "",
          partKinds: ["flat", "tube"],
          options: [{ id: "black", name: "Black" }],
          preselected: false,
          active: true,
          sortOrder: 0,
        },
        rate: {
          rateCardId: "card",
          serviceId: "coat",
          setup: 35,
          perPart: 2,
          perSqFt: 4,
          extraDays: 4,
        },
      },
    ],
  };
}

const read = (sample: { analysis: unknown }, changes: Partial<PartAnalysis> = {}) => ({
  ...partAnalysisSchema.parse(sample.analysis),
  ...changes,
});
const onSheet = (
  sheetStockId = QUARTER,
  changes: Partial<Extract<PartConfiguration, { process: "sheet" }>> = {},
): PartConfiguration => ({
  process: "sheet",
  sheetStockId,
  bends: null,
  services: [],
  ...changes,
});
const onTube = (services: PartConfiguration["services"] = []): PartConfiguration => ({
  process: "tube",
  tubeStockId: SQUARE_2,
  services,
});

function priced(...args: Parameters<typeof evaluate>) {
  const result = evaluate(...args);
  if (result.status !== "priced") throw new Error(JSON.stringify(result.issues));
  return result;
}
function issues(...args: Parameters<typeof evaluate>) {
  const result = evaluate(...args);
  if (result.status === "priced") throw new Error("Expected no price");
  return result.issues.map(({ code, resolution }) => `${code}:${resolution}`);
}

test("a flat plate costs what a hand calculation says", () => {
  // Material 96/144 x 1.38 x 7.15 = 6.578, cutting 52.854 x 0.03 = 1.58562, 6 starts = 0.60.
  const each = 6.578 + 1.58562 + 0.6;
  const one = priced(read(flat), onSheet(), 1, catalog());
  expect(one.breakdown.unitCost).toBeCloseTo(each + 15, 6);
  expect(one.unitPriceCents).toBe(Math.ceil(((each + 15) / 0.7) * 100));
  const ten = priced(read(flat), onSheet(), 10, catalog());
  expect(ten.unitPriceCents).toBe(Math.ceil(((each + 1.5) / 0.7) * 100));
  expect(ten.totalCents).toBe(ten.unitPriceCents * 10);
  expect(ten.breaks.find(({ quantity }) => quantity === 1)?.unitPriceCents).toBe(
    one.unitPriceCents,
  );
});

test("bends are charged each, with their setup spread over the quantity", () => {
  const result = priced(read(bent), onSheet(EIGHTH), 10, catalog());
  expect(result.breakdown.lines.find(({ kind }) => kind === "bending")?.unitCost).toBeCloseTo(3);
});

test("tube is charged by length", () => {
  const result = priced(read(tube), onTube(), 1, catalog());
  expect(result.breakdown.unitCost).toBeCloseTo(2 * 1.38 * 4 + 17.6569 * 0.02 + 0.2 + 20);
});

test("a finish adds its charges and days", () => {
  const services = [{ serviceId: "coat", optionId: "black" }];
  const sheetPart = priced(read(flat), onSheet(QUARTER, { services }), 1, catalog());
  expect(sheetPart.breakdown.lines.at(-1)?.unitCost).toBeCloseTo(37 + (4 * 2 * 93.7683) / 144);
  expect(sheetPart.productionDays).toBe(9);
  const tubePart = priced(read(tube), onTube(services), 1, catalog());
  expect(tubePart.breakdown.lines.at(-1)?.unitCost).toBeCloseTo(37 + (4 * 8 * 24) / 144);
});

test("the discount for the highest quantity reached applies", () => {
  const discounts = [
    { minQuantity: 100, discount: 0.1 },
    { minQuantity: 10, discount: 0.05 },
  ];
  expect([1, 9, 10, 99, 100, 500].map((q) => discountFor(q, discounts))).toEqual([
    0, 0, 0.05, 0.05, 0.1, 0.1,
  ]);
});

test("a price is never below cost", () => {
  expect(sellingPriceCents(10, 0.3, 0)).toBe(1429);
  expect(sellingPriceCents(10, 0, 0)).toBe(1000);
  expect(sellingPriceCents(0.001, 0, 0)).toBe(1);
  expect(sellingPriceCents(10, 0.3, 0.31)).toBeNull();
  expect(sellingPriceCents(0, 0.3, 0)).toBeNull();

  const generous = catalog({
    card: { quantityDiscounts: [{ minQuantity: 100, discount: 0.4 }] },
  });
  expect(issues(read(flat), onSheet(), 100, generous)).toEqual(["below_cost:custom_quote"]);
  const breaks = priced(read(flat), onSheet(), 1, generous).breaks;
  expect(breaks.map(({ quantity }) => quantity)).toEqual([1, 2, 10, 50]);
});

test("a price too large for the database goes to a person", () => {
  const dear = catalog({
    sheets: [sheet(QUARTER, 0.25, { materialPerSqFt: 100_000, setup: 1e8 })],
  });
  expect(issues(read(flat), onSheet(), 1, dear)).toEqual(["below_cost:custom_quote"]);
});

test("parts that can't be measured are never priced", () => {
  expect(issues(read(unsupported), onSheet(), 1, catalog())).toEqual([
    "unsupported_part:custom_quote",
  ]);
  for (const changes of [
    { cutLengthIn: null },
    { cutStarts: null },
    { areaSqIn: null },
    { flatSizeIn: null },
    { kind: "bent" as const, bends: [] },
    {
      warnings: [
        { code: "open_contour" as const, severity: "blocking" as const, message: "Gap", at: null },
      ],
    },
  ]) {
    expect(issues(read(flat, changes), onSheet(), 1, catalog())).toEqual([
      "unsupported_part:custom_quote",
    ]);
  }
  expect(issues(read(tube, { tube: null }), onTube(), 1, catalog())).toEqual([
    "unsupported_part:custom_quote",
  ]);
});

test("the material has to suit the file", () => {
  expect(issues(read(tube), onSheet(), 1, catalog())).toEqual(["wrong_process:fix"]);
  expect(issues(read(bent), onSheet(QUARTER), 1, catalog())).toEqual(["thickness_mismatch:fix"]);
  expect(issues(read(flat), onSheet(SQUARE_2), 1, catalog())).toEqual(["not_offered:fix"]);
  expect(issues(read(flat), onSheet(), 1, catalog({ sheets: [] }))).toEqual([
    "not_offered:custom_quote",
  ]);
  const wide = read(tube);
  wide.tube!.widthIn = 3;
  expect(issues(wide, onTube(), 1, catalog())).toEqual(["profile_mismatch:custom_quote"]);
});

test("size and hole limits, either way round", () => {
  const sized = (a: number, b: number) => read(flat, { flatSizeIn: [a, b] });
  expect(priced(sized(154, 70), onSheet(), 1, catalog()).status).toBe("priced");
  expect(priced(sized(70, 154), onSheet(), 1, catalog()).status).toBe("priced");
  expect(issues(sized(80, 80), onSheet(), 1, catalog())).toEqual(["too_large:custom_quote"]);
  expect(issues(sized(12, 0.2), onSheet(), 1, catalog())).toEqual(["too_small:custom_quote"]);
  const holes = [{ shape: "round" as const, minWidthIn: 0.2, count: 1 }];
  const thick = catalog({
    sheets: [sheet(QUARTER, 0.25, { minHoleIn: 0.25 }), sheet(EIGHTH, 0.12, {})],
  });
  expect(issues(read(flat, { holes }), onSheet(), 1, thick)).toEqual(["hole_too_small:fix"]);
  expect(
    issues(read(tube), onTube(), 1, catalog({ tubes: [tubeOffer({ maxLengthIn: 20 })] })),
  ).toEqual(["too_large:custom_quote"]);
});

test("bending limits", () => {
  const only = (rate: Partial<SheetOffer["rate"]>) =>
    catalog({ sheets: [sheet(EIGHTH, 0.12, rate)] });
  expect(issues(read(bent), onSheet(EIGHTH), 1, only({ bendEach: null }))).toEqual([
    "bend_not_available:custom_quote",
  ]);
  expect(issues(read(bent), onSheet(EIGHTH), 1, only({ maxBendLengthIn: 3 }))).toEqual([
    "bend_too_long:custom_quote",
  ]);
  expect(issues(read(bent), onSheet(EIGHTH), 1, only({ maxBendAngleDeg: 45 }))).toEqual([
    "bend_not_available:custom_quote",
  ]);
  expect(issues(read(bent), onSheet(EIGHTH), 1, only({ maxBendRadiusIn: 0.1 }))).toEqual([
    "bend_not_available:custom_quote",
  ]);
  expect(issues(read(bent), onSheet(EIGHTH), 1, only({ minFlangeIn: 2 }))).toEqual([
    "flange_too_short:custom_quote",
  ]);
  const beside = (changes: Partial<PartAnalysis["bends"][number]>) =>
    read(bent, { bends: [{ ...read(bent).bends[0], ...changes }] });
  for (const cutoutDistanceIn of [0, 0.3])
    expect(issues(beside({ cutoutDistanceIn }), onSheet(EIGHTH), 1, catalog())).toEqual([
      "cutout_near_bend:custom_quote",
    ]);
  const near = beside({ cutoutDistanceIn: 0.4 });
  expect(priced(near, onSheet(EIGHTH), 1, catalog()).status).toBe("priced");
  // What wasn't measured can't be checked, so a person looks at it.
  const holes = [{ shape: "round" as const, minWidthIn: 0.5, count: 1 }];
  for (const part of [
    beside({ flangeIn: undefined }),
    beside({ cutoutDistanceIn: undefined }),
    read(bent, { holes }),
  ]) {
    expect(issues(part, onSheet(EIGHTH), 1, catalog())).toEqual(["unsupported_part:custom_quote"]);
    expect(estimate(part, onSheet(EIGHTH), 1, catalog())).not.toBeNull();
  }
  const open = read(bent, {
    thicknessIn: null,
    bends: [
      {
        angleDeg: null,
        insideRadiusIn: null,
        lengthIn: 4,
        direction: null,
        flangeIn: 1.9,
        cutoutDistanceIn: null,
      },
    ],
  });
  expect(issues(open, onSheet(EIGHTH), 1, catalog())).toEqual(["bend_angle_missing:fix"]);
  expect(issues(open, onSheet(EIGHTH, { bends: [] }), 1, catalog())).toEqual([
    "bend_angle_missing:fix",
  ]);
  const bends = [{ angleDeg: 90, direction: "up" as const }];
  expect(priced(open, onSheet(EIGHTH, { bends }), 1, catalog()).status).toBe("priced");
  // The angle the customer chooses has to be possible too.
  const folded = [{ angleDeg: 180, direction: "up" as const }];
  expect(issues(open, onSheet(EIGHTH, { bends: folded }), 1, catalog())).toEqual([
    "bend_not_available:custom_quote",
  ]);
  // Nobody would be charged for a bend the file doesn't have.
  expect(issues(read(flat), onSheet(QUARTER, { bends }), 1, catalog())).toEqual([
    "bend_angle_missing:fix",
  ]);
  // The file already says 90 up, so the customer can't ask for something else.
  expect(priced(read(bent), onSheet(EIGHTH, { bends }), 1, catalog()).status).toBe("priced");
  for (const other of [
    { angleDeg: 45, direction: "up" as const },
    { angleDeg: 90, direction: "down" as const },
  ])
    expect(issues(read(bent), onSheet(EIGHTH, { bends: [other] }), 1, catalog())).toEqual([
      "bend_angle_missing:fix",
    ]);
});

test("services have to be offered, suit the part and have a valid option", () => {
  const withServices = (analysis: PartAnalysis, ...services: PartConfiguration["services"]) =>
    issues(
      analysis,
      onSheet(analysis.kind === "bent" ? EIGHTH : QUARTER, { services }),
      1,
      catalog(),
    );
  const no = ["service_not_available:fix"];
  expect(withServices(read(flat), { serviceId: "welding", optionId: null })).toEqual(no);
  expect(withServices(read(flat), { serviceId: "coat", optionId: null })).toEqual(no);
  expect(withServices(read(flat), { serviceId: "coat", optionId: "pink" })).toEqual(no);
  expect(withServices(read(bent), { serviceId: "coat", optionId: "black" })).toEqual(no);
  const coat = { serviceId: "coat", optionId: "black" };
  expect(withServices(read(flat), coat, coat)).toEqual(no);
});

test("an estimate ignores limits, but never guesses", () => {
  const long = read(flat, { flatSizeIn: [160, 20] });
  expect(issues(long, onSheet(), 1, catalog())).toEqual(["too_large:custom_quote"]);
  expect(estimate(long, onSheet(), 1, catalog())?.unitPriceCents).toBeGreaterThan(0);
  expect(estimate(read(unsupported), onSheet(), 1, catalog())).toBeNull();
  expect(estimate(read(flat), onSheet(SQUARE_2), 1, catalog())).toBeNull();
  const flatOnly = catalog({ sheets: [sheet(EIGHTH, 0.12, { bendEach: null })] });
  expect(estimate(read(bent), onSheet(EIGHTH), 1, flatOnly)).toBeNull();
});

test("weight and size for shipping use the chosen thickness, and whole tube", () => {
  const plate = priced(read(flat), onSheet(), 1, catalog());
  expect(plate.unitSizeIn).toEqual([12, 8, 0.25]);
  expect(plate.unitWeightLb).toBeCloseTo(93.7683 * 0.25 * 0.284, 3);
  const post = priced(read(tube), onTube(), 1, catalog());
  expect(post.unitSizeIn).toEqual([24, 2, 2]);
  expect(post.unitWeightLb).toBeCloseTo((4 - 1.76 ** 2) * 24 * 0.284, 3);
});

test("one reason for the whole part when nothing fits it", () => {
  const blocked = (analysis: PartAnalysis, sheets?: SheetOffer[]) =>
    checkStock(analysis, sheets ?? catalog().sheets).blocked.map(({ code }) => code);
  expect(blocked(read(flat))).toEqual([]);
  expect(blocked(read(flat, { flatSizeIn: [200, 20] }))).toEqual(["too_large"]);
  expect(blocked(read(bent, { thicknessIn: 1 }))).toEqual(["thickness_mismatch"]);
  // The quarter inch sheet is the wrong thickness, so the reason is the eighth inch one's.
  expect(
    blocked(read(bent), [sheet(QUARTER, 0.25, {}), sheet(EIGHTH, 0.12, { bendEach: null })]),
  ).toEqual(["bend_not_available"]);
  expect(blocked(read(flat), [])).toEqual(["not_offered"]);
});
