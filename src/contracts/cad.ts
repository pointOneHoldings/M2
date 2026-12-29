/**
 * The contract between the store and the Python CAD reader.
 *
 * This file is the source of truth. `pnpm contracts:generate` writes the JSON
 * Schemas in `contracts/cad-reader/`, which the reader tests itself against.
 * Read `contracts/cad-reader/README.md` for the rules a schema can't express.
 *
 * All lengths are inches, whatever units the customer's file uses.
 */
import { z } from "zod";

export const CAD_CONTRACT_VERSION = 1;

export const cadFormatSchema = z.enum(["dxf", "step"]);
export const lengthUnitSchema = z.enum(["in", "mm"]);

const length = z.number().nonnegative();
const positiveLength = z.number().positive();

const uploadTargetSchema = z
  .object({
    url: z.url().describe("PUT the file body here. Short-lived and single-purpose."),
    headers: z.record(z.string(), z.string()).describe("Send exactly these headers with the PUT."),
  })
  .describe("Where the reader stores a preview file");

export const cadRequestSchema = z.object({
  contractVersion: z.literal(CAD_CONTRACT_VERSION),
  requestId: z.string().min(1).describe("Opaque id to include in logs"),
  file: z.object({
    url: z.url().describe("GET this to download the customer's file. Short-lived."),
    name: z.string().min(1).describe("Original file name. Untrusted: never use it as a path."),
    format: cadFormatSchema,
    sizeBytes: z.number().int().positive(),
  }),
  unitsOverride: lengthUnitSchema
    .nullable()
    .describe("Set when the customer corrects the units. Wins over the file's own units."),
  previews: z.object({
    glb: uploadTargetSchema,
    svg: uploadTargetSchema,
  }),
});

export const partKindSchema = z.enum(["flat", "bent", "tube", "unsupported"]);
export const tubeProfileSchema = z.enum(["round", "square", "rect"]);

export const cadWarningCodeSchema = z.enum([
  "units_assumed",
  "scale_suspicious",
  "open_contour",
  "duplicate_geometry",
  "self_intersection",
  "ignored_entities",
  "text_not_outlined",
  "multiple_parts",
  "no_cut_geometry",
  "non_uniform_thickness",
  "not_sheet_or_tube",
  "unsupported_tube_profile",
  "unsupported_bend",
  "non_through_feature",
  "beveled_edge",
  "low_confidence",
  "preview_failed",
  "other",
]);

export const cadWarningSchema = z.object({
  code: cadWarningCodeSchema,
  severity: z
    .enum(["info", "warning", "blocking"])
    .describe("blocking: the part can't be priced instantly and goes to a custom quote"),
  message: z.string().min(1).describe("One plain sentence the customer can act on"),
  at: z
    .tuple([z.number(), z.number(), z.number()])
    .nullable()
    .describe("Where on the part, in preview coordinates"),
});

export const cadBendSchema = z.object({
  angleDeg: z
    .number()
    .gt(0)
    .max(180)
    .nullable()
    .describe(
      "How far the metal turns from flat: an L bracket is 90, a slight kink is 10. null for DXF bend lines without an angle, which the customer then picks.",
    ),
  insideRadiusIn: length.nullable().describe("null when unknown, as with DXF bend lines"),
  lengthIn: positiveLength.describe("Length along the bend line"),
  direction: z.enum(["up", "down"]).nullable(),
  line: z
    .tuple([z.tuple([z.number(), z.number()]), z.tuple([z.number(), z.number()])])
    .nullable()
    .optional()
    .describe("Ends of the bend line in the SVG's coordinates, so the store can number it"),
  flangeIn: positiveLength
    .optional()
    .describe(
      "Shortest flange beside the bend, on the flat pattern: square to the bend's centre line, on both sides and along its whole length, to the part's outer edge or the next bend's centre line. Leave out when it can't be measured, and the part goes to a custom quote.",
    ),
  cutoutDistanceIn: length
    .nullable()
    .optional()
    .describe(
      "Shortest distance on the flat pattern from the bend's centre line to a cutout inside the part. 0 when a cutout crosses the bend, null when there are no cutouts. Leave out when it can't be measured, and the part goes to a custom quote.",
    ),
});

export const cadHoleSchema = z.object({
  shape: z.enum(["round", "slot", "other"]),
  minWidthIn: positiveLength.describe("Diameter, slot width, or narrowest width"),
  count: z.number().int().positive(),
});

export const cadTubeSchema = z.object({
  profile: tubeProfileSchema,
  widthIn: positiveLength.describe("Outside width, the larger side. Diameter when round."),
  heightIn: positiveLength.describe("Outside height. Equals widthIn when round or square."),
  wallIn: positiveLength,
  cornerRadiusIn: length.nullable().describe("Outside corner radius. null when round."),
  lengthIn: positiveLength.describe("Overall length along the axis, tip to tip"),
  angledEnds: z.number().int().min(0).max(2).describe("Ends not cut square to the axis"),
});

/** What a price needs is there for the kind of part, and nothing is priced that can't be cut. */
function checkKind(part: z.infer<typeof analysisFields>, ctx: z.RefinementCtx) {
  const rule = (ok: boolean, message: string) => {
    if (!ok) ctx.addIssue({ code: "custom", message });
  };
  const blocked = part.warnings.some((warning) => warning.severity === "blocking");
  const cut = part.cutLengthIn !== null && part.cutStarts !== null;

  rule((part.kind === "tube") === (part.tube !== null), "tube is set only for a tube");
  rule(part.kind === "bent" || part.bends.length === 0, "only a bent part has bends");
  rule(part.kind !== "bent" || blocked || part.bends.length > 0, "a bent part needs its bends");
  rule(
    part.units.source !== "assumed" || part.warnings.some((w) => w.code === "units_assumed"),
    "assumed units need a units_assumed warning",
  );
  if (part.kind === "unsupported") {
    const empty = [
      part.flatSizeIn,
      part.thicknessIn,
      part.areaSqIn,
      part.cutLengthIn,
      part.cutStarts,
    ].every((value) => value === null);
    rule(empty, "an unsupported part must not have measurements a price could use");
    rule(blocked, "an unsupported part needs a blocking warning");
  } else {
    rule(cut, "cutLengthIn and cutStarts are required");
    if (part.kind !== "tube")
      rule(
        blocked || (part.flatSizeIn !== null && part.areaSqIn !== null),
        "flat size is required",
      );
  }
}

const analysisFields = z.object({
  kind: partKindSchema,
  units: z.object({
    used: z
      .enum(["in", "ft", "mm", "cm", "m"])
      .describe("The units the file was read in. Customers can only correct them to in or mm."),
    source: z
      .enum(["file", "override", "assumed"])
      .describe("assumed: the file didn't say, so ask the customer to confirm the size"),
  }),
  sizeIn: z
    .tuple([length, length, length])
    .describe("Finished part's overall size, largest first. The last value is 0 for a DXF."),
  flatSizeIn: z
    .tuple([positiveLength, positiveLength])
    .nullable()
    .describe(
      "Smallest rectangle around the unfolded part, longest side first. null for tube, or when a bent part can't be unfolded.",
    ),
  thicknessIn: positiveLength.nullable().describe("Sheet thickness. null for a DXF and for tube."),
  areaSqIn: positiveLength
    .nullable()
    .describe("Net area of one unfolded face, holes removed. null for tube."),
  volumeCuIn: positiveLength.nullable().describe("null for a DXF"),
  cutLengthIn: positiveLength
    .nullable()
    .describe("Total laser path for one part, outline and holes. null when unsupported."),
  cutStarts: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe("Pierces: one per closed contour. null when unsupported."),
  holes: z.array(cadHoleSchema).describe("Cutouts grouped by shape and width"),
  bends: z.array(cadBendSchema).describe("One entry per bend. Empty unless kind is bent."),
  tube: cadTubeSchema.nullable().describe("Set only when kind is tube"),
  previews: z.object({
    glb: z.boolean().describe("true once the GLB was uploaded"),
    svg: z.boolean().describe("true once the SVG was uploaded"),
    nominalThicknessIn: positiveLength
      .nullable()
      .describe("DXF only: thickness the GLB was extruded to, so the viewer can rescale it"),
    svgViewBox: z
      .tuple([z.number(), z.number(), positiveLength, positiveLength])
      .nullable()
      .optional()
      .describe("The SVG's viewBox: x, y, width, height"),
  }),
  warnings: z.array(cadWarningSchema),
});

export const partAnalysisSchema = analysisFields.superRefine(checkKind);

export const cadErrorCodeSchema = z.enum([
  "invalid_request",
  "unauthorized",
  "download_failed",
  "file_too_large",
  "file_unreadable",
  "file_empty",
  "timeout",
  "internal",
]);

const responseBase = {
  contractVersion: z.literal(CAD_CONTRACT_VERSION),
  readerVersion: z.string().min(1).describe("Changes whenever measurements could change"),
};

export const cadResponseSchema = z.discriminatedUnion("status", [
  z.object({
    ...responseBase,
    status: z.literal("ok"),
    durationMs: z.number().int().nonnegative(),
    analysis: partAnalysisSchema,
  }),
  z.object({
    ...responseBase,
    status: z.literal("error"),
    error: z.object({
      code: cadErrorCodeSchema,
      message: z
        .string()
        .min(1)
        .describe("Plain sentence. Shown to the customer for file_* codes."),
      retryable: z.boolean(),
    }),
  }),
]);

export type CadFormat = z.infer<typeof cadFormatSchema>;
export type LengthUnit = z.infer<typeof lengthUnitSchema>;
export type CadRequest = z.infer<typeof cadRequestSchema>;
export type CadResponse = z.infer<typeof cadResponseSchema>;
export type PartAnalysis = z.infer<typeof partAnalysisSchema>;
export type PartKind = z.infer<typeof partKindSchema>;
export type TubeProfile = z.infer<typeof tubeProfileSchema>;
export type CadWarning = z.infer<typeof cadWarningSchema>;
export type CadBend = z.infer<typeof cadBendSchema>;
export type CadTube = z.infer<typeof cadTubeSchema>;
export type CadErrorCode = z.infer<typeof cadErrorCodeSchema>;
