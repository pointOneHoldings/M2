/** What the customer has picked so far, and turning it into a configuration to price. */
import type { CadBend, PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration, SelectedService } from "@/contracts/configuration";
import type { OptionMaterial, OptionStock, PartOptions } from "@/contracts/pricing";

/** An angle and direction are null until the file or the customer gives them. */
export type BendChoice = { angleDeg: number | null; direction: "up" | "down" | null };

export type Choices = {
  materialId: string | null;
  stockId: string | null;
  bends: BendChoice[];
  services: SelectedService[];
};

/** A drawing shows where the bends are, but often not how far or which way. */
export const customerSetsBends = (analysis: PartAnalysis) =>
  analysis.bends.some((bend) => bend.angleDeg === null || bend.direction === null);

const fromFile = ({ angleDeg, direction }: CadBend): BendChoice => ({ angleDeg, direction });

/** Starts from saved choices, dropping any that the store no longer offers. */
export function initialChoices(
  analysis: PartAnalysis,
  options: PartOptions,
  saved: PartConfiguration | null,
): Choices {
  const savedStockId =
    saved && (saved.process === "sheet" ? saved.sheetStockId : saved.tubeStockId);
  const found = findStock(options, savedStockId);
  const bends =
    saved?.process === "sheet" && saved.bends?.length === analysis.bends.length
      ? saved.bends
      : analysis.bends.map(fromFile);
  const available = options.services.filter((service) => !service.issue);
  const services = saved
    ? saved.services.filter(({ serviceId, optionId }) => {
        const service = available.find(({ id }) => id === serviceId);
        if (!service) return false;
        return service.options.length === 0
          ? optionId === null
          : service.options.some(({ id }) => id === optionId);
      })
    : available
        .filter((service) => service.preselected)
        .map((service) => ({
          serviceId: service.id,
          optionId: service.options[0]?.id ?? null,
        }));
  return {
    materialId: found?.material.id ?? null,
    stockId: found && !found.stock.issue ? found.stock.id : null,
    bends,
    services,
  };
}

export function findStock(options: PartOptions, stockId: string | null) {
  for (const material of options.materials) {
    const stock = material.stock.find(({ id }) => id === stockId);
    if (stock) return { material, stock };
  }
  return null;
}

/**
 * The stock to select along with a material: the one just like the last choice if it's
 * available, or the only one that fits, as when a STEP file fixes the thickness.
 */
export function stockForMaterial(material: OptionMaterial, previous: OptionStock | null) {
  const available = material.stock.filter((stock) => !stock.issue);
  if (available.length === 1) return available[0];
  return available.find((stock) => previous && stock.label === previous.label) ?? null;
}

export const bendsAreComplete = (choices: Choices) =>
  choices.bends.every(({ angleDeg, direction }) => angleDeg !== null && direction !== null);

/** Null until there is a material to price. */
export function toConfiguration(
  choices: Choices,
  analysis: PartAnalysis,
  process: PartOptions["process"],
): PartConfiguration | null {
  const { stockId, services } = choices;
  if (!stockId) return null;
  if (process === "tube") return { process, tubeStockId: stockId, services };
  const bends = choices.bends.flatMap(({ angleDeg, direction }) =>
    angleDeg !== null && direction !== null ? [{ angleDeg, direction }] : [],
  );
  // Left null, the price says which choice is missing.
  const complete = bends.length === choices.bends.length;
  return {
    process,
    sheetStockId: stockId,
    bends: customerSetsBends(analysis) && complete ? bends : null,
    services,
  };
}

/** The bends and services in words, for a quote request that names no material to go with them. */
export function describeExtras(choices: Choices, analysis: PartAnalysis, options: PartOptions) {
  const bends = customerSetsBends(analysis)
    ? choices.bends.flatMap(({ angleDeg, direction }, index) =>
        angleDeg !== null || direction !== null
          ? [
              `Bend ${index + 1}: ${angleDeg === null ? "angle not set" : `${angleDeg}°`}, ${direction ?? "direction not set"}`,
            ]
          : [],
      )
    : [];
  const services = choices.services.flatMap(({ serviceId, optionId }) => {
    const service = options.services.find(({ id }) => id === serviceId);
    if (!service) return [];
    const option = service.options.find(({ id }) => id === optionId);
    return [option ? `${service.name}: ${option.name}` : service.name];
  });
  return [...bends, ...services].join("; ");
}
