/** The price of a part. Pure functions, so the same inputs always give the same price. */
import type { PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import {
  QUANTITY_BREAKS,
  type ConfigurationIssue,
  type CostBreakdown,
  type CostLine,
  type PriceBreak,
} from "@/contracts/pricing";
import type { QuantityDiscount } from "@/db/schema/catalog";
import type { Catalog, ServiceOffer, StockOffer } from "./catalog";
import { checkBends, checkPart, checkServices, checkStock, offersFor, processOf } from "./rules";

const SQ_IN_PER_SQ_FT = 144;
/** The largest total that fits in the database, about $21 million. */
const MAX_TOTAL_CENTS = 2_147_483_647;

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

const stockIdOf = (configuration: PartConfiguration) =>
  configuration.process === "sheet" ? configuration.sheetStockId : configuration.tubeStockId;

const selectedServices = (configuration: PartConfiguration, catalog: Catalog) =>
  catalog.services.filter(({ service }) =>
    configuration.services.some(({ serviceId }) => serviceId === service.id),
  );

/** The price if there were no limits. Null when something it needs isn't known. */
export function estimate(
  analysis: PartAnalysis,
  configuration: PartConfiguration,
  quantity: number,
  catalog: Catalog,
) {
  if (checkPart(analysis).length > 0) return null;
  const offer = offersFor(analysis, catalog).find(
    ({ stock }) => stock.id === stockIdOf(configuration),
  );
  const services = selectedServices(configuration, catalog);
  if (!offer || services.length < configuration.services.length) return null;
  if (analysis.kind === "bent" && offer.process === "sheet" && offer.rate.bendEach === null)
    return null;
  return priceFor(analysis, offer, services, quantity, catalog.card);
}

export type Evaluation =
  | {
      status: "priced";
      unitPriceCents: number;
      totalCents: number;
      breaks: PriceBreak[];
      productionDays: number;
      breakdown: CostBreakdown;
    }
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

  const stockId = stockIdOf(configuration);
  const offers = offersFor(analysis, catalog);
  const offer = offers.find(({ stock }) => stock.id === stockId);
  const { issuesByStockId, notOffered } = checkStock(analysis, offers);
  const issues = [
    ...(issuesByStockId.get(stockId) ?? [notOffered]),
    ...checkBends(analysis, configuration),
    ...checkServices(analysis, configuration.services, catalog.services),
  ];
  if (!offer || issues.length > 0) return unavailable(...issues);

  const services = selectedServices(configuration, catalog);
  const priceAt = (count: number) => priceFor(analysis, offer, services, count, catalog.card);

  const { unitPriceCents, breakdown } = priceAt(quantity);
  if (unitPriceCents === null || unitPriceCents * quantity > MAX_TOTAL_CENTS) {
    return unavailable({
      code: "below_cost",
      message: "This quantity needs a quote from our team.",
      resolution: "custom_quote",
    });
  }
  return {
    status: "priced",
    unitPriceCents,
    totalCents: unitPriceCents * quantity,
    breaks: QUANTITY_BREAKS.flatMap((count) => {
      const price = priceAt(count).unitPriceCents;
      return price === null ? [] : [{ quantity: count, unitPriceCents: price }];
    }),
    productionDays: services.reduce(
      (days, { rate }) => days + rate.extraDays,
      catalog.card.productionDays,
    ),
    breakdown,
  };
}
