/** The columns of the rates tables, used by both the editor and its validation. */
const DOLLARS = 100_000;
const INCHES = 10_000;

export type RateField = {
  label: string;
  unit: string;
  max: number;
  optional?: boolean;
  integer?: boolean;
};

export const SHEET_FIELDS = {
  materialPerSqFt: { label: "Material", unit: "$ / sq ft", max: DOLLARS },
  cutPerIn: { label: "Cutting", unit: "$ / in", max: DOLLARS },
  cutStart: { label: "Cut start", unit: "$ each", max: DOLLARS },
  setup: { label: "Setup", unit: "$ / line", max: DOLLARS },
  bendEach: { label: "Bend", unit: "$ each", max: DOLLARS, optional: true },
  bendSetup: { label: "Bend setup", unit: "$ / line", max: DOLLARS, optional: true },
  maxBendLengthIn: { label: "Longest bend", unit: "in", max: INCHES, optional: true },
  maxBendAngleDeg: { label: "Sharpest bend", unit: "° from flat", max: 180, optional: true },
  maxBendRadiusIn: { label: "Largest radius", unit: "in, inside", max: INCHES, optional: true },
  maxLengthIn: { label: "Max length", unit: "in", max: INCHES },
  maxWidthIn: { label: "Max width", unit: "in", max: INCHES },
  minLengthIn: { label: "Min length", unit: "in", max: INCHES },
  minWidthIn: { label: "Min width", unit: "in", max: INCHES },
  minHoleIn: { label: "Min hole", unit: "in", max: INCHES },
} as const satisfies Record<string, RateField>;

export const TUBE_FIELDS = {
  materialPerFt: { label: "Material", unit: "$ / ft", max: DOLLARS },
  cutPerIn: { label: "Cutting", unit: "$ / in", max: DOLLARS },
  cutStart: { label: "Cut start", unit: "$ each", max: DOLLARS },
  setup: { label: "Setup", unit: "$ / line", max: DOLLARS },
  maxLengthIn: { label: "Max length", unit: "in", max: INCHES },
  minLengthIn: { label: "Min length", unit: "in", max: INCHES },
  minHoleIn: { label: "Min hole", unit: "in", max: INCHES },
} as const satisfies Record<string, RateField>;

export const SERVICE_FIELDS = {
  setup: { label: "Setup", unit: "$ / line", max: DOLLARS },
  perPart: { label: "Per part", unit: "$ each", max: DOLLARS },
  perSqFt: { label: "By area", unit: "$ / sq ft", max: DOLLARS },
  extraDays: { label: "Extra days", unit: "days", max: 365, integer: true },
} as const satisfies Record<string, RateField>;

export type FieldSet = Record<string, RateField>;
