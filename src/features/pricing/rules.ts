/** What can be made. Pure functions: measurements and rates in, reasons why not out. */
import type { PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration, SelectedService } from "@/contracts/configuration";
import type { ConfigurationIssue, ConfigurationIssueCode } from "@/contracts/pricing";
import type { Catalog, ServiceOffer, StockOffer } from "./catalog";

/** Absorbs rounding in the file and the database when comparing with a limit. */
const LIMIT_TOLERANCE_IN = 0.001;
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

/** Problems with the part itself, which no choice of material can solve. */
export function checkPart(analysis: PartAnalysis): ConfigurationIssue[] {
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

/** Whether a part that passed `checkPart` can be made from this stock. */
function stockProblems(analysis: PartAnalysis, offer: StockOffer) {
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
      else if (rate.maxBendLengthIn !== null && longest > rate.maxBendLengthIn + LIMIT_TOLERANCE_IN)
        add(
          "bend_too_long",
          `The longest bend is ${inches(longest)} in. In ${name} we bend up to ${inches(rate.maxBendLengthIn)} in.`,
        );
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

/**
 * Checks a part that passed `checkPart` against all the stock for its process. An issue is
 * only marked `fix` when some other stock really does work for this part.
 */
export function checkStock(analysis: PartAnalysis, offers: StockOffer[]) {
  const checked = offers.map((offer) => ({ offer, problems: stockProblems(analysis, offer) }));
  const resolution = checked.some(({ problems }) => problems.length === 0) ? "fix" : "custom_quote";
  return {
    notOffered: issue("not_offered", "We don't offer this material right now.", resolution),
    issuesByStockId: new Map(
      checked.map(({ offer, problems }) => [
        offer.stock.id,
        problems.map(({ code, message }) => issue(code, message, resolution)),
      ]),
    ),
  };
}

/** Whether the customer has filled in the bends that the file left open. */
export function checkBends(analysis: PartAnalysis, configuration: PartConfiguration) {
  if (analysis.kind !== "bent" || configuration.process !== "sheet") return [];
  const chosen = configuration.bends;
  const complete = chosen
    ? chosen.length === analysis.bends.length
    : analysis.bends.every((bend) => bend.angleDeg !== null && bend.direction !== null);
  return complete
    ? []
    : [issue("bend_angle_missing", "Choose an angle and direction for every bend.", "fix")];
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
