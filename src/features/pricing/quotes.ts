import "server-only";
import { and, eq } from "drizzle-orm";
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
import { db, parts, quotes } from "@/db";
import { loadCatalog } from "./catalog";
import { evaluate } from "./engine";
import { checkPart, checkServiceForPart, checkStock, offersFor, processOf } from "./rules";

export type PriceInput = {
  partId: string;
  ownerId: string;
  configuration: PartConfiguration;
  quantity: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The owner's measured part, or null. */
async function getAnalysis({ partId, ownerId }: { partId: string; ownerId: string }) {
  const [part] = await db()
    .select({ analysis: parts.analysis })
    .from(parts)
    .where(and(eq(parts.id, partId), eq(parts.ownerId, ownerId), eq(parts.status, "ready")));
  return part?.analysis ?? null;
}

async function work(input: PriceInput) {
  const configuration = partConfigurationSchema.parse(input.configuration);
  const quantity = quantitySchema.parse(input.quantity);
  const [analysis, catalog] = await Promise.all([getAnalysis(input), loadCatalog()]);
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
  const result = evaluate(analysis, configuration, quantity, catalog);
  return result.status === "priced"
    ? { ...result, configuration, quantity, card: catalog.card }
    : result;
}

/** The price to show. Nothing is saved, and nothing here says what the part costs us. */
export async function priceConfiguration(input: PriceInput): Promise<PriceResult> {
  const result = await work(input);
  if (result.status === "unavailable") return result;
  const { status, quantity, unitPriceCents, totalCents, breaks, productionDays } = result;
  return { status, quantity, unitPriceCents, totalCents, breaks, productionDays };
}

/** Works the price out again and saves it, so a cart can point at it. */
export async function saveQuote(
  input: PriceInput,
): Promise<{ quote: SavedQuote } | { issues: ConfigurationIssue[] }> {
  const result = await work(input);
  if (result.status === "unavailable") return { issues: result.issues };
  const { card, configuration, quantity, unitPriceCents, totalCents, productionDays } = result;
  const [quote] = await db()
    .insert(quotes)
    .values({
      partId: input.partId,
      rateCardId: card.id,
      configuration,
      quantity,
      unitPriceCents,
      totalCents,
      productionDays,
      costBreakdown: result.breakdown,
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
}

/**
 * Everything on offer for this kind of part, each with the reason it can't be used, if any.
 * Null when the part isn't this owner's or hasn't been measured. For a part that can't be
 * priced instantly, every stock carries that reason, but can still be named in a request.
 */
export async function getPartOptions(input: {
  partId: string;
  ownerId: string;
}): Promise<PartOptions | null> {
  const [analysis, catalog] = await Promise.all([getAnalysis(input), loadCatalog()]);
  if (!analysis) return null;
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
