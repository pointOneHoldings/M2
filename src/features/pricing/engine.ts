/** The price of a part. Pure functions, so the same inputs always give the same price. */
import type { PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import type {
  ConfigurationIssue,
  CostBreakdown,
  CostLine,
  PartShipping,
  PriceBreak,
} from "@/contracts/pricing";
import type { QuantityDiscount } from "@/db/schema/catalog";
import type { Catalog, ServiceOffer, StockOffer } from "./catalog";
import {
  checkBends,
  checkMeasurements,
  checkPart,
  checkServices,
  checkStock,
  offersFor,
  processOf,
} from "./rules";

const SQ_IN_PER_SQ_FT = 144;
/** The largest unit price that fits in the database, about $21 million. */
const MAX_UNIT_CENTS = 2_147_483_647;

/** Area a coating covers: both faces of a sheet part, or the outside of a tube. */
function coatedSqFt(analysis: PartAnalysis) {
  const { tube } = analysis;
  if (!tube) return (2 * analysis.areaSqIn!) / SQ_IN_PER_SQ_FT;
  const around =
    tube.profile === "round" ? Math.PI * tube.widthIn : 2 * (tube.widthIn + tube.heightIn);
  return (around * tube.lengthIn) / SQ_IN_PER_SQ_FT;
}

/** What MachineTop charges for one part. Setup is charged once and spread over the quantity. */
function costLines(
  analysis: PartAnalysis,
  offer: StockOffer,
  services: ServiceOffer[],
  wasteFactor: number,
  quantity: number,
): CostLine[] {
  let material: number;
  if (offer.process === "sheet") {
    // The rectangle around the part, not its net area: the cutouts are paid for too.
    const [length, width] = analysis.flatSizeIn!;
    material = ((length * width) / SQ_IN_PER_SQ_FT) * wasteFactor * offer.rate.materialPerSqFt;
  } else {
    material = (analysis.tube!.lengthIn / 12) * wasteFactor * offer.rate.materialPerFt;
  }
  const { rate } = offer;
  const lines: CostLine[] = [
    { kind: "material", label: "Material, with waste", unitCost: material },
    { kind: "cutting", label: "Cutting", unitCost: analysis.cutLengthIn! * rate.cutPerIn },
    { kind: "cut_starts", label: "Cut starts", unitCost: analysis.cutStarts! * rate.cutStart },
    { kind: "setup", label: "Setup", unitCost: rate.setup / quantity },
  ];
  if (offer.process === "sheet" && analysis.kind === "bent") {
    const { bendEach, bendSetup } = offer.rate;
    lines.push({
      kind: "bending",
      label: "Bending, with setup",
      unitCost: analysis.bends.length * bendEach! + bendSetup / quantity,
    });
  }
  for (const { service, rate: serviceRate } of services) {
    lines.push({
      kind: "service",
      label: service.name,
      unitCost:
        serviceRate.setup / quantity +
        serviceRate.perPart +
        serviceRate.perSqFt * coatedSqFt(analysis),
    });
  }
  return lines;
}

export const discountFor = (quantity: number, discounts: QuantityDiscount[]) =>
  discounts
    .filter(({ minQuantity }) => minQuantity <= quantity)
    .reduce((best, next) => (next.minQuantity > best.minQuantity ? next : best), {
      minQuantity: 0,
      discount: 0,
    }).discount;

/** Null when a discount would take the price below cost, or the rates come to nothing. */
export function sellingPriceCents(cost: number, margin: number, discount: number) {
  const price = (cost / (1 - margin)) * (1 - discount);
  if (cost <= 0 || price < cost - 1e-9) return null;
  // Rounds up, so a part that costs a fraction of a cent is never sold at a loss.
  return Math.ceil(price * 100 - 1e-6);
}

function priceFor(
  analysis: PartAnalysis,
  offer: StockOffer,
  services: ServiceOffer[],
  quantity: number,
  { margin, wasteFactor, quantityDiscounts }: Catalog["card"],
) {
  const lines = costLines(analysis, offer, services, wasteFactor, quantity);
  const unitCost = lines.reduce((sum, line) => sum + line.unitCost, 0);
  const quantityDiscount = discountFor(quantity, quantityDiscounts);
  const breakdown: CostBreakdown = { lines, unitCost, margin, quantityDiscount };
  return { unitPriceCents: sellingPriceCents(unitCost, margin, quantityDiscount), breakdown };
}

/** The offers a configuration names. Undefined stock means it isn't offered. */
function choose(analysis: PartAnalysis, configuration: PartConfiguration, catalog: Catalog) {
  const stockId =
    configuration.process === "sheet" ? configuration.sheetStockId : configuration.tubeStockId;
  const offers = offersFor(analysis, catalog);
  return {
    stockId,
    offers,
    offer: offers.find(({ stock }) => stock.id === stockId),
    services: catalog.services.filter(({ service }) =>
      configuration.services.some(({ serviceId }) => serviceId === service.id),
    ),
  };
}

/** One part's weight and size. Uses the stock's thickness, which a DXF doesn't give. */
export function shippingOf(analysis: PartAnalysis, offer: StockOffer): PartShipping {
  const [length, width, height] = analysis.sizeIn;
  let volume: number;
  let unitSizeIn = analysis.sizeIn;
  if (offer.process === "sheet") {
    volume = analysis.areaSqIn! * offer.stock.thicknessIn;
    const size = [length, width, Math.max(height, offer.stock.thicknessIn)];
    unitSizeIn = size.sort((a, b) => b - a) as PartShipping["unitSizeIn"];
  } else {
    // The whole length of tube, before holes, so the weight is never too low.
    const { profile, widthIn, heightIn, wallIn } = offer.stock;
    const inner = (side: number) => side - 2 * wallIn;
    const section =
      profile === "round"
        ? (Math.PI / 4) * (widthIn ** 2 - inner(widthIn) ** 2)
        : widthIn * heightIn - inner(widthIn) * inner(heightIn);
    volume = section * analysis.tube!.lengthIn;
  }
  // The database keeps four decimals and refuses a weight of zero.
  const unitWeightLb = Math.ceil(volume * offer.material.densityLbPerCuIn * 10_000) / 10_000;
  return { unitWeightLb, unitSizeIn };
}

/**
 * Cost, price and shipping if there were no limits. Null when something isn't known. The
 * price alone is null when it would be below cost.
 */
export function estimate(
  analysis: PartAnalysis,
  configuration: PartConfiguration,
  quantity: number,
  catalog: Catalog,
) {
  if (checkMeasurements(analysis).length > 0) return null;
  const { offer, services } = choose(analysis, configuration, catalog);
  if (!offer || services.length < configuration.services.length) return null;
  const cantBend = offer.process === "sheet" && offer.rate.bendEach === null;
  if (analysis.kind === "bent" && cantBend) return null;
  return {
    ...priceFor(analysis, offer, services, quantity, catalog.card),
    ...shippingOf(analysis, offer),
  };
}

export type Evaluation =
  | ({
      status: "priced";
      unitPriceCents: number;
      totalCents: number;
      breaks: PriceBreak[];
      productionDays: number;
      breakdown: CostBreakdown;
    } & PartShipping)
  | { status: "unavailable"; issues: ConfigurationIssue[] };

const unavailable = (...issues: ConfigurationIssue[]): Evaluation => ({
  status: "unavailable",
  issues,
});

export function evaluate(
  analysis: PartAnalysis,
  configuration: PartConfiguration,
  quantity: number,
  catalog: Catalog,
): Evaluation {
  const partIssues = checkPart(analysis);
  if (partIssues.length > 0) return unavailable(...partIssues);

  if (configuration.process !== processOf(analysis)) {
    return unavailable({
      code: "wrong_process",
      message:
        analysis.kind === "tube"
          ? "This file is a tube. Choose a tube material."
          : "This file is a sheet part. Choose a sheet material.",
      resolution: "fix",
    });
  }

  const { stockId, offers, offer, services } = choose(analysis, configuration, catalog);
  const { issuesByStockId, notOffered } = checkStock(analysis, offers, configuration);
  const issues = [
    ...(issuesByStockId.get(stockId) ?? [notOffered]),
    ...checkBends(analysis, configuration),
    ...checkServices(analysis, configuration.services, catalog.services),
  ];
  if (!offer || issues.length > 0) return unavailable(...issues);

  const priceAt = (count: number) => priceFor(analysis, offer, services, count, catalog.card);

  const { unitPriceCents, breakdown } = priceAt(quantity);
  if (unitPriceCents === null || unitPriceCents > MAX_UNIT_CENTS) {
    return unavailable({
      code: "below_cost",
      message: "This part needs a quote from our team.",
      resolution: "custom_quote",
    });
  }
  return {
    status: "priced",
    unitPriceCents,
    totalCents: unitPriceCents * quantity,
    breaks: catalog.card.quantityBreaks.flatMap((count) => {
      const price = priceAt(count).unitPriceCents;
      return price === null ? [] : [{ quantity: count, unitPriceCents: price }];
    }),
    productionDays: services.reduce(
      (days, { rate }) => days + rate.extraDays,
      catalog.card.productionDays,
    ),
    breakdown,
    ...shippingOf(analysis, offer),
  };
}
