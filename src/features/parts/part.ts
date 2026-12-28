/** What the browser may know about a part, and how to describe it. Safe to import anywhere. */
import type { CadFormat, LengthUnit, PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";

export type PartView = {
  id: string;
  name: string;
  format: CadFormat;
  configuration: PartConfiguration | null;
  /** Null when there is no preview, such as the outline of a tube. */
  glbUrl: string | null;
  svgUrl: string | null;
} & (
  | { status: "uploading" | "analyzing"; analysis: null; error: null }
  | { status: "ready"; analysis: PartAnalysis; error: null }
  | { status: "failed"; analysis: null; error: { message: string; retryable: boolean } }
);

export type ReadyPart = Extract<PartView, { status: "ready" }>;

export const MAX_FILES_AT_ONCE = 10;

const KIND_NAMES = {
  flat: "Flat part",
  bent: "Bent part",
  tube: "Tube",
  unsupported: "Custom quote",
} as const;

export const kindName = (analysis: PartAnalysis) => KIND_NAMES[analysis.kind];

const MM_PER_IN = 25.4;

const number = (value: number, digits: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: digits });

export const formatInches = (value: number) => `${number(value, 3)} in`;

/** Such as `12 × 8 in`. Leaves out the zero thickness of a drawing. */
export function formatSize(analysis: PartAnalysis, unit: LengthUnit) {
  const sides = analysis.sizeIn.filter((side) => side > 0);
  const text = sides.map((side) => (unit === "in" ? number(side, 3) : number(side * MM_PER_IN, 1)));
  return `${text.join(" × ")} ${unit}`;
}

/** Problems that mean a person has to price the part. */
export const blockingWarnings = (analysis: PartAnalysis) =>
  analysis.warnings.filter((warning) => warning.severity === "blocking");

export const needsCustomQuote = (analysis: PartAnalysis) =>
  analysis.kind === "unsupported" || blockingWarnings(analysis).length > 0;
