/** What can be made. Pure functions: measurements and rates in, reasons why not out. */
import type { PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration, SelectedService } from "@/contracts/configuration";
import type { ConfigurationIssue, ConfigurationIssueCode } from "@/contracts/pricing";
import type { Catalog, ServiceOffer, StockOffer } from "./catalog";

/** Absorbs rounding in the file and the database when comparing with a limit. */
const LIMIT_TOLERANCE_IN = 0.001;
/** Absorbs rounding in the file: a bend drawn at 90 may be measured as 90.02. */
const ANGLE_TOLERANCE_DEG = 0.5;
/** How far a tube's outside may be from the stock size and still be that stock. */
const TUBE_SIDE_TOLERANCE_IN = 0.02;

/** 16 gauge is drawn as 0.0598, 0.06 or 0.0625, so nearly equal thicknesses match. */
const thicknessMatches = (drawn: number, stock: number) =>
  Math.abs(drawn - stock) <= Math.max(0.005, stock * 0.05) + 1e-9;

const inches = (value: number) => String(Math.round(value * 1000) / 1000);
const size = (length: number, width: number) => `${inches(length)} × ${inches(width)} in`;

const issue = (
  code: ConfigurationIssueCode,
  message: string,
  resolution: ConfigurationIssue["resolution"],
): ConfigurationIssue => ({ code, message, resolution });

export const processOf = (analysis: PartAnalysis): PartConfiguration["process"] =>
  analysis.kind === "tube" ? "tube" : "sheet";

export const offersFor = (analysis: PartAnalysis, catalog: Catalog): StockOffer[] =>
  processOf(analysis) === "tube" ? catalog.tubes : catalog.sheets;

/** Why the part can't even be costed: something about it wasn't or can't be measured. */
export function checkMeasurements(analysis: PartAnalysis): ConfigurationIssue[] {
  const blocking = analysis.warnings.filter((warning) => warning.severity === "blocking");
  if (blocking.length > 0) {
    return blocking.map(({ message }) => issue("unsupported_part", message, "custom_quote"));
  }
  const measured =
    analysis.cutLengthIn !== null &&
    analysis.cutStarts !== null &&
    (analysis.kind === "tube"
      ? analysis.tube !== null
      : analysis.flatSizeIn !== null && analysis.areaSqIn !== null);
  const bendsMissing = analysis.kind === "bent" && analysis.bends.length === 0;
  if (analysis.kind === "unsupported" || !measured || bendsMissing) {
    return [issue("unsupported_part", "This part needs a quote from our team.", "custom_quote")];
  }
  return [];
}

/** Problems with the part itself, which no choice of material can solve. */
export function checkPart(analysis: PartAnalysis): ConfigurationIssue[] {
  const problems = checkMeasurements(analysis);
  if (problems.length > 0) return problems;
  // Without these, nobody knows whether the press brake can hold the part.
  const unchecked = analysis.bends.some(
    ({ flangeIn, cutoutDistanceIn }) =>
      flangeIn === undefined ||
      cutoutDistanceIn === undefined ||
      // Null says there are no cutouts, so it can't be right when there are.
      (cutoutDistanceIn === null && analysis.holes.length > 0),
  );
  return unchecked
    ? [issue("unsupported_part", "Our team has to check the bends on this part.", "custom_quote")]
    : [];
}

/** Each bend's angle: the file's, or the customer's where the file leaves it open. */
const bendAngles = (analysis: PartAnalysis, configuration?: PartConfiguration) =>
  analysis.bends.map(
    ({ angleDeg }, index) =>
      angleDeg ??
      (configuration?.process === "sheet" ? configuration.bends?.[index]?.angleDeg : null) ??
      null,
  );

/** Whether a part that passed `checkPart` can be made from this stock. */
function stockProblems(analysis: PartAnalysis, offer: StockOffer, angles: (number | null)[]) {
  const problems: { code: ConfigurationIssueCode; message: string }[] = [];
  const add = (code: ConfigurationIssueCode, message: string) => problems.push({ code, message });
  const name = `${offer.material.name} ${offer.material.grade}, ${offer.stock.label}`;

  if (offer.process === "sheet") {
    const { rate, stock } = offer;
    if (analysis.thicknessIn !== null && !thicknessMatches(analysis.thicknessIn, stock.thicknessIn))
      add(
        "thickness_mismatch",
        `Your file is ${inches(analysis.thicknessIn)} in thick, and this sheet is ${inches(stock.thicknessIn)} in.`,
      );
    const [length, width] = [...analysis.flatSizeIn!].sort((a, b) => b - a);
    if (
      length > rate.maxLengthIn + LIMIT_TOLERANCE_IN ||
      width > rate.maxWidthIn + LIMIT_TOLERANCE_IN
    )
      add(
        "too_large",
        `This part is ${size(length, width)} flat. The largest we cut from ${name} is ${size(rate.maxLengthIn, rate.maxWidthIn)}.`,
      );
    if (
      length < rate.minLengthIn - LIMIT_TOLERANCE_IN ||
      width < rate.minWidthIn - LIMIT_TOLERANCE_IN
    )
      add(
        "too_small",
        `This part is ${size(length, width)} flat. The smallest we cut from ${name} is ${size(rate.minLengthIn, rate.minWidthIn)}.`,
      );
    if (analysis.kind === "bent") {
      const longest = Math.max(...analysis.bends.map((bend) => bend.lengthIn));
      if (rate.bendEach === null) add("bend_not_available", `We don't bend ${name}.`);
      else {
        if (longest > rate.maxBendLengthIn! + LIMIT_TOLERANCE_IN)
          add(
            "bend_too_long",
            `The longest bend is ${inches(longest)} in. In ${name} we bend up to ${inches(rate.maxBendLengthIn!)} in.`,
          );
        const sharpest = Math.max(...angles.map((angle) => angle ?? 0));
        if (sharpest > rate.maxBendAngleDeg! + ANGLE_TOLERANCE_DEG)
          add(
            "bend_not_available",
            `The sharpest bend turns ${inches(sharpest)}°. In ${name} we bend up to ${inches(rate.maxBendAngleDeg!)}°.`,
          );
        const flange = Math.min(...analysis.bends.map((bend) => bend.flangeIn!));
        if (flange < rate.minFlangeIn! - LIMIT_TOLERANCE_IN)
          add(
            "flange_too_short",
            `The shortest flange is ${inches(flange)} in from its bend line. In ${name} it has to be at least ${inches(rate.minFlangeIn!)} in.`,
          );
        const cutout = Math.min(...analysis.bends.map((bend) => bend.cutoutDistanceIn ?? Infinity));
        if (cutout === 0 || cutout < rate.minCutoutToBendIn! - LIMIT_TOLERANCE_IN)
          add(
            "cutout_near_bend",
            cutout === 0
              ? "A cutout crosses a bend line."
              : `A cutout is ${inches(cutout)} in from a bend line. In ${name} it has to be at least ${inches(rate.minCutoutToBendIn!)} in away.`,
          );
        const roundest = Math.max(...analysis.bends.map((bend) => bend.insideRadiusIn ?? 0));
        if (roundest > rate.maxBendRadiusIn! + LIMIT_TOLERANCE_IN)
          add(
            "bend_not_available",
            `The roundest bend has an inside radius of ${inches(roundest)} in. In ${name} we bend up to ${inches(rate.maxBendRadiusIn!)} in.`,
          );
      }
    }
  } else {
    const { rate, stock } = offer;
    const tube = analysis.tube!;
    const sideMatches = (drawn: number, side: number) =>
      Math.abs(drawn - side) <= TUBE_SIDE_TOLERANCE_IN + 1e-9;
    if (
      tube.profile !== stock.profile ||
      !sideMatches(tube.widthIn, stock.widthIn) ||
      !sideMatches(tube.heightIn, stock.heightIn) ||
      !thicknessMatches(tube.wallIn, stock.wallIn)
    )
      add("profile_mismatch", "This tube is a different shape, size or wall from your file.");
    if (tube.lengthIn > rate.maxLengthIn + LIMIT_TOLERANCE_IN)
      add(
        "too_large",
        `This part is ${inches(tube.lengthIn)} in long. The longest we cut from this tube is ${inches(rate.maxLengthIn)} in.`,
      );
    if (tube.lengthIn < rate.minLengthIn - LIMIT_TOLERANCE_IN)
      add(
        "too_small",
        `This part is ${inches(tube.lengthIn)} in long. The shortest we cut from this tube is ${inches(rate.minLengthIn)} in.`,
      );
  }

  const smallest = Math.min(...analysis.holes.map((hole) => hole.minWidthIn));
  if (smallest < offer.rate.minHoleIn - LIMIT_TOLERANCE_IN)
    add(
      "hole_too_small",
      `The smallest cutout is ${inches(smallest)} in wide. In ${name} it has to be at least ${inches(offer.rate.minHoleIn)} in.`,
    );
  return problems;
}

type Problem = ReturnType<typeof stockProblems>[number];

/** One reason for the whole part, for when no single material has been picked. */
function noStockFits(
  analysis: PartAnalysis,
  checked: { problems: Problem[] }[],
): ConfigurationIssue {
  const isMismatch = ({ code }: Problem) =>
    code === "thickness_mismatch" || code === "profile_mismatch";
  const rightStock = checked.filter(({ problems }) => !problems.some(isMismatch));
  const codes = new Set(
    (rightStock.length > 0 ? rightStock : checked).map(({ problems }) => problems[0].code),
  );
  // Different materials can fail for different reasons. Then no one reason is the answer.
  const code = codes.size === 1 ? [...codes][0] : "not_offered";
  // Only the stock that matches the file was compared, so the reason says so.
  const materials =
    analysis.kind === "tube"
      ? "our tubes in this shape and size"
      : `our materials${analysis.thicknessIn === null ? "" : " in this thickness"}`;
  const messages: Partial<Record<ConfigurationIssueCode, string>> = {
    thickness_mismatch: `We don't stock sheet that is ${inches(analysis.thicknessIn ?? 0)} in thick.`,
    profile_mismatch: "We don't stock tube in this shape, size and wall.",
    too_large: `This part is larger than we can cut from any of ${materials}.`,
    too_small: `This part is smaller than we can cut from any of ${materials}.`,
    hole_too_small: `The smallest cutout is too small for all of ${materials}.`,
    bend_not_available: `We can't make these bends in any of ${materials}.`,
    flange_too_short: `A flange is too short to bend in any of ${materials}.`,
    cutout_near_bend: `A cutout is too close to a bend for all of ${materials}.`,
    bend_too_long: `The longest bend is too long for all of ${materials}.`,
  };
  return issue(
    code,
    messages[code] ?? "None of the materials we offer right now suit this part.",
    "custom_quote",
  );
}

/**
 * Checks a part that passed `checkPart` against all the stock for its process. An issue is
 * only marked `fix` when some other stock really does work for this part. Pass the
 * configuration, if there is one, for the bend angles the customer chose.
 */
export function checkStock(
  analysis: PartAnalysis,
  offers: StockOffer[],
  configuration?: PartConfiguration,
) {
  const angles = bendAngles(analysis, configuration);
  const checked = offers.map((offer) => ({
    offer,
    problems: stockProblems(analysis, offer, angles),
  }));
  const resolution = checked.some(({ problems }) => problems.length === 0) ? "fix" : "custom_quote";
  return {
    blocked: resolution === "fix" ? [] : [noStockFits(analysis, checked)],
    notOffered: issue("not_offered", "We don't offer this material right now.", resolution),
    issuesByStockId: new Map(
      checked.map(({ offer, problems }) => [
        offer.stock.id,
        problems.map(({ code, message }) => issue(code, message, resolution)),
      ]),
    ),
  };
}

/** Whether every bend has an angle and direction, and the customer's agree with the file's. */
export function checkBends(analysis: PartAnalysis, configuration: PartConfiguration) {
  if (configuration.process !== "sheet") return [];
  const problem = (message: string) => [issue("bend_angle_missing", message, "fix")];
  const chosen = configuration.bends;
  if (analysis.kind !== "bent")
    return chosen?.length ? problem("This part has no bends to set.") : [];
  const complete = chosen
    ? chosen.length === analysis.bends.length
    : analysis.bends.every((bend) => bend.angleDeg !== null && bend.direction !== null);
  if (!complete) return problem("Choose an angle and direction for every bend.");
  // The flat size was measured for the file's bends, so another angle would make another part.
  const changed = analysis.bends.findIndex(({ angleDeg, direction }, index) => {
    const choice = chosen?.[index];
    if (!choice) return false;
    return (
      (angleDeg !== null && Math.abs(choice.angleDeg - angleDeg) > ANGLE_TOLERANCE_DEG) ||
      (direction !== null && choice.direction !== direction)
    );
  });
  return changed === -1
    ? []
    : problem(`Bend ${changed + 1} doesn't match your file. Change the file to change the bend.`);
}

export const checkServiceForPart = (
  analysis: PartAnalysis,
  { service }: ServiceOffer,
): ConfigurationIssue | null =>
  service.partKinds.some((kind) => kind === analysis.kind)
    ? null
    : issue("service_not_available", `${service.name} isn't available for this part.`, "fix");

export function checkServices(
  analysis: PartAnalysis,
  selected: SelectedService[],
  offers: ServiceOffer[],
): ConfigurationIssue[] {
  const problem = (message: string) => issue("service_not_available", message, "fix");
  const seen = new Set<string>();
  return selected.flatMap(({ serviceId, optionId }) => {
    const offer = offers.find(({ service }) => service.id === serviceId);
    if (!offer) return [problem("One of the services you chose is no longer offered.")];
    const { name, options } = offer.service;
    if (seen.has(serviceId)) return [problem(`${name} is selected twice.`)];
    seen.add(serviceId);
    const unavailable = checkServiceForPart(analysis, offer);
    if (unavailable) return [unavailable];
    const optionIsValid =
      options.length === 0 ? optionId === null : options.some((option) => option.id === optionId);
    return optionIsValid ? [] : [problem(`Choose an option for ${name.toLowerCase()}.`)];
  });
}
