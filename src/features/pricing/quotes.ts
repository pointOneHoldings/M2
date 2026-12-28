import "server-only";
import { and, eq } from "drizzle-orm";
import type { PartAnalysis } from "@/contracts/cad";
import {
  partConfigurationSchema,
  quantitySchema,
  type PartConfiguration,
} from "@/contracts/configuration";
import type {
  ConfigurationIssue,
  OptionMaterial,
  PartOptions,
  PriceResult,
  SavedQuote,
} from "@/contracts/pricing";
import { db, parts, quotes, type Queryable } from "@/db";
import { loadCatalog, type Catalog } from "./catalog";
import { estimate, evaluate } from "./engine";
import { checkPart, checkServiceForPart, checkStock, offersFor, processOf } from "./rules";

export type PriceInput = {
  partId: string;
  ownerId: string;
  configuration: PartConfiguration;
  quantity: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

type PartRef = { partId: string; ownerId: string };

const analysisQuery = ({ partId, ownerId }: PartRef, tx: Queryable = db()) =>
  tx
    .select({ analysis: parts.analysis })
    .from(parts)
    .where(and(eq(parts.id, partId), eq(parts.ownerId, ownerId), eq(parts.status, "ready")));

const parseInput = (input: PriceInput) => ({
  ...input,
  configuration: partConfigurationSchema.parse(input.configuration),
  quantity: quantitySchema.parse(input.quantity),
});

function price(
  { configuration, quantity }: PriceInput,
  analysis: PartAnalysis | null | undefined,
  catalog: Catalog | null,
) {
  const stop = (issue: ConfigurationIssue) => ({
    status: "unavailable" as const,
    issues: [issue],
  });
  if (!analysis) {
    return stop({
      code: "not_analyzed",
      message: "This part hasn't been measured yet.",
      resolution: "fix",
    });
  }
  if (!catalog) {
    return stop({
      code: "not_offered",
      message: "Instant prices aren't available right now.",
      resolution: "custom_quote",
    });
  }
  return evaluate(analysis, configuration, quantity, catalog);
}

/** The price to show. Nothing is saved, and nothing here says what the part costs us. */
export async function priceConfiguration(input: PriceInput): Promise<PriceResult> {
  const parsed = parseInput(input);
  const [[part], catalog] = await Promise.all([analysisQuery(parsed), loadCatalog()]);
  const result = price(parsed, part?.analysis, catalog);
  if (result.status === "unavailable") return result;
  const { status, unitPriceCents, totalCents, breaks, productionDays } = result;
  return {
    status,
    quantity: parsed.quantity,
    unitPriceCents,
    totalCents,
    breaks,
    productionDays,
  };
}

/** Works the price out again and saves it, so a cart can point at it. */
export async function saveQuote(
  input: PriceInput,
): Promise<{ quote: SavedQuote } | { issues: ConfigurationIssue[] }> {
  const parsed = parseInput(input);
  const catalog = await loadCatalog();
  return db().transaction(async (tx) => {
    // The lock stops the part being measured again, at another size, until the quote is saved.
    const [part] = await analysisQuery(parsed, tx).for("share");
    const result = price(parsed, part?.analysis, catalog);
    if (result.status === "unavailable") return { issues: result.issues };
    const { card } = catalog!;
    const { unitPriceCents, totalCents, productionDays, breakdown } = result;
    const [quote] = await tx
      .insert(quotes)
      .values({
        partId: parsed.partId,
        rateCardId: card.id,
        configuration: parsed.configuration,
        quantity: parsed.quantity,
        unitPriceCents,
        totalCents,
        productionDays,
        costBreakdown: breakdown,
        expiresAt: new Date(Date.now() + card.quoteValidDays * DAY_MS),
      })
      // Named columns: the cost breakdown must not leave the server.
      .returning({
        id: quotes.id,
        partId: quotes.partId,
        configuration: quotes.configuration,
        quantity: quotes.quantity,
        unitPriceCents: quotes.unitPriceCents,
        totalCents: quotes.totalCents,
        productionDays: quotes.productionDays,
        expiresAt: quotes.expiresAt,
      });
    return { quote };
  });
}

/**
 * For an admin pricing by hand: our cost and usual price for a part outside the limits. Null
 * when it wasn't measured well enough or the choices have no rate. Never show it to a customer.
 */
export async function estimatePrice(
  analysis: PartAnalysis,
  configuration: PartConfiguration,
  quantity: number,
) {
  const catalog = await loadCatalog();
  const price = catalog && estimate(analysis, configuration, quantity, catalog);
  if (!price || price.unitPriceCents === null) return null;
  return {
    quantity,
    costCents: Math.ceil(price.breakdown.unitCost * 100 - 1e-6),
    unitPriceCents: price.unitPriceCents,
  };
}

/**
 * Everything on offer for this kind of part, each with the reason it can't be used, if any.
 * Null when the part isn't this owner's or hasn't been measured. For a part that can't be
 * priced instantly, every stock carries that reason, but can still be named in a request.
 */
export async function getPartOptions(input: PartRef): Promise<PartOptions | null> {
  const [[part], catalog] = await Promise.all([analysisQuery(input), loadCatalog()]);
  if (!part?.analysis) return null;
  const { analysis } = part;
  const process = processOf(analysis);
  if (!catalog) return { process, materials: [], services: [] };

  const offers = offersFor(analysis, catalog);
  const [partIssue] = checkPart(analysis);
  const issues = partIssue ? null : checkStock(analysis, offers).issuesByStockId;

  const materials = new Map<string, OptionMaterial>();
  for (const offer of offers) {
    const { id, category, name, grade, description } = offer.material;
    if (!materials.has(id))
      materials.set(id, { id, category, name, grade, description, stock: [] });
    const common = {
      id: offer.stock.id,
      label: offer.stock.label,
      issue: partIssue ?? issues?.get(offer.stock.id)?.[0] ?? null,
    };
    if (offer.process === "sheet") {
      const { thicknessIn } = offer.stock;
      materials.get(id)!.stock.push({ ...common, process: "sheet", thicknessIn });
    } else {
      const { profile, widthIn, heightIn, wallIn } = offer.stock;
      materials
        .get(id)!
        .stock.push({ ...common, process: "tube", profile, widthIn, heightIn, wallIn });
    }
  }
  return {
    process,
    materials: [...materials.values()],
    services: catalog.services.map((offer) => {
      const { id, kind, name, description, options, preselected } = offer.service;
      const issue = partIssue ?? checkServiceForPart(analysis, offer);
      return { id, kind, name, description, options, preselected, issue };
    }),
  };
}
