/** The columns of the rates tables, used by both the editor and its validation. */
const DOLLARS = { max: 100_000, decimals: 5 };
const INCHES = { max: 10_000, decimals: 4 };

export type RateField = {
  label: string;
  unit: string;
  max: number;
  /** What the column keeps. */
  decimals: number;
  optional?: boolean;
};

export const SHEET_FIELDS = {
  materialPerSqFt: { label: "Material", unit: "$ / sq ft", ...DOLLARS },
  cutPerIn: { label: "Cutting", unit: "$ / in", ...DOLLARS },
  cutStart: { label: "Cut start", unit: "$ each", ...DOLLARS },
  setup: { label: "Setup", unit: "$ / line", ...DOLLARS },
  bendEach: { label: "Bend", unit: "$ each", ...DOLLARS, optional: true },
  bendSetup: { label: "Bend setup", unit: "$ / line", ...DOLLARS, optional: true },
  maxBendLengthIn: { label: "Longest bend", unit: "in", ...INCHES, optional: true },
  maxBendAngleDeg: {
    label: "Sharpest bend",
    unit: "° from flat",
    max: 180,
    decimals: 2,
    optional: true,
  },
  maxBendRadiusIn: { label: "Largest radius", unit: "in, inside", ...INCHES, optional: true },
  minFlangeIn: { label: "Min flange", unit: "in, from bend", ...INCHES, optional: true },
  minCutoutToBendIn: {
    label: "Hole to bend",
    unit: "in, at least",
    ...INCHES,
    optional: true,
  },
  maxLengthIn: { label: "Max length", unit: "in", ...INCHES },
  maxWidthIn: { label: "Max width", unit: "in", ...INCHES },
  minLengthIn: { label: "Min length", unit: "in", ...INCHES },
  minWidthIn: { label: "Min width", unit: "in", ...INCHES },
  minHoleIn: { label: "Min hole", unit: "in", ...INCHES },
} as const satisfies Record<string, RateField>;

export const TUBE_FIELDS = {
  materialPerFt: { label: "Material", unit: "$ / ft", ...DOLLARS },
  cutPerIn: { label: "Cutting", unit: "$ / in", ...DOLLARS },
  cutStart: { label: "Cut start", unit: "$ each", ...DOLLARS },
  setup: { label: "Setup", unit: "$ / line", ...DOLLARS },
  maxLengthIn: { label: "Max length", unit: "in", ...INCHES },
  minLengthIn: { label: "Min length", unit: "in", ...INCHES },
  minHoleIn: { label: "Min hole", unit: "in", ...INCHES },
} as const satisfies Record<string, RateField>;

export const SERVICE_FIELDS = {
  setup: { label: "Setup", unit: "$ / line", ...DOLLARS },
  perPart: { label: "Per part", unit: "$ each", ...DOLLARS },
  perSqFt: { label: "By area", unit: "$ / sq ft", ...DOLLARS },
  extraDays: { label: "Extra days", unit: "days", max: 365, decimals: 0 },
} as const satisfies Record<string, RateField>;

export type FieldSet = Record<string, RateField>;
