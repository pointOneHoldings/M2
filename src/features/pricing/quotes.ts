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
import { db, parts, quoteCosts, quotes, type Queryable } from "@/db";
import { env } from "@/server/env";
import { loadCatalog, type Catalog } from "./catalog";
import { estimate, evaluate } from "./engine";
import { checkPart, checkServiceForPart, checkStock, offersFor, processOf } from "./rules";

export type PriceInput = {
  partId: string;
  ownerId: string;
  configuration: PartConfiguration;
  quantity: number;
  /** `parts.analyzedAt` as an ISO string, if the caller showed measurements to the customer. */
  measuredAt?: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

type PartRef = { partId: string; ownerId: string };

type MeasuredPart = Pick<typeof parts.$inferSelect, "status" | "analysis" | "analyzedAt">;

const partQuery = ({ partId, ownerId }: PartRef, tx: Queryable = db()) =>
  tx
    .select({ status: parts.status, analysis: parts.analysis, analyzedAt: parts.analyzedAt })
    .from(parts)
    .where(and(eq(parts.id, partId), eq(parts.ownerId, ownerId)));

/** A part being measured again still holds its old analysis, which mustn't be used. */
const analysisOf = (part?: MeasuredPart) => (part?.status === "ready" ? part.analysis : null);

function notMeasured(part?: MeasuredPart) {
  if (!part) return "We can't find this part. Please upload it again.";
  if (part.status === "failed") return "We couldn't read this file. Please upload it again.";
  return "We're still measuring this part.";
}

const parseInput = (input: PriceInput) => ({
  ...input,
  configuration: partConfigurationSchema.parse(input.configuration),
  quantity: quantitySchema.parse(input.quantity),
});

const NO_RATES: ConfigurationIssue = {
  code: "not_offered",
  message: "Instant prices aren't available right now.",
  resolution: "custom_quote",
};

/** Made-up rates must never sell a real part. Admins still see estimates from them. */
export const hasRealRates = ({ card }: Pick<Catalog, "card">) =>
  !card.placeholder || env().NODE_ENV !== "production" || env().ALLOW_STAND_INS;

function price(
  { configuration, quantity, measuredAt }: PriceInput,
  part: MeasuredPart | undefined,
  catalog: Catalog | null,
) {
  const analysis = analysisOf(part);
  const stop = (issue: ConfigurationIssue) => ({
    status: "unavailable" as const,
    issues: [issue],
  });
  if (!analysis) {
    return stop({
      code: "not_analyzed",
      message: notMeasured(part),
      resolution: "fix",
    });
  }
  if (measuredAt !== undefined && part?.analyzedAt?.toISOString() !== measuredAt) {
    return stop({
      code: "not_analyzed",
      message: "This part was measured again. Reload the page to see its new size.",
      resolution: "fix",
    });
  }
  if (!catalog || !hasRealRates(catalog)) return stop(NO_RATES);
  return evaluate(analysis, configuration, quantity, catalog);
}

/** The price to show. Nothing is saved, and nothing here says what the part costs us. */
export async function priceConfiguration(input: PriceInput): Promise<PriceResult> {
  const parsed = parseInput(input);
  const [[part], catalog] = await Promise.all([partQuery(parsed), loadCatalog()]);
  const result = price(parsed, part, catalog);
  if (result.status === "unavailable") return result;
  const { status, unitPriceCents, totalCents, breaks, productionDays } = result;
  const { unitWeightLb, unitSizeIn } = result;
  return {
    status,
    quantity: parsed.quantity,
    unitPriceCents,
    totalCents,
    breaks,
    productionDays,
    unitWeightLb,
    unitSizeIn,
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
    const [part] = await partQuery(parsed, tx).for("share");
    const result = price(parsed, part, catalog);
    if (result.status === "unavailable") return { issues: result.issues };
    const { card } = catalog!;
    const { unitPriceCents, totalCents, productionDays, unitWeightLb, unitSizeIn } = result;
    const [quote] = await tx
      .insert(quotes)
      .values({
        partId: parsed.partId,
        rateCardId: card.id,
        configuration: parsed.configuration,
        analysis: part.analysis!,
        quantity: parsed.quantity,
        unitPriceCents,
        totalCents,
        productionDays,
        unitWeightLb,
        unitSizeIn,
        expiresAt: new Date(Date.now() + card.quoteValidDays * DAY_MS),
      })
      .returning({
        id: quotes.id,
        partId: quotes.partId,
        configuration: quotes.configuration,
        quantity: quotes.quantity,
        unitPriceCents: quotes.unitPriceCents,
        totalCents: quotes.totalCents,
        productionDays: quotes.productionDays,
        unitWeightLb: quotes.unitWeightLb,
        unitSizeIn: quotes.unitSizeIn,
        shippingCents: quotes.shippingCents,
        expiresAt: quotes.expiresAt,
      });
    await tx.insert(quoteCosts).values({ quoteId: quote.id, breakdown: result.breakdown });
    return { quote };
  });
}

/**
 * For an admin pricing by hand: cost, usual price, weight and size for a part outside the
 * limits. Null when it can't be worked out. Never show it to a customer.
 */
export async function estimatePrice(
  analysis: PartAnalysis,
  configuration: PartConfiguration,
  quantity: number,
) {
  const catalog = await loadCatalog();
  const result = catalog && estimate(analysis, configuration, quantity, catalog);
  if (!result) return null;
  const { breakdown, ...rest } = result;
  return { ...rest, quantity, costCents: Math.ceil(breakdown.unitCost * 100 - 1e-6) };
}

/**
 * Everything on offer for this kind of part, each with the reason it can't be used, if any.
 * Null when the part isn't this owner's or hasn't been measured. For a part that can't be
 * priced instantly, every stock carries that reason, but can still be named in a request.
 */
export async function getPartOptions(input: PartRef): Promise<PartOptions | null> {
  const [[part], catalog] = await Promise.all([partQuery(input), loadCatalog()]);
  const analysis = analysisOf(part);
  if (!analysis) return null;
  const process = processOf(analysis);
  if (!catalog) return { process, blocked: [NO_RATES], materials: [], services: [] };

  const offers = offersFor(analysis, catalog);
  const partIssues = hasRealRates(catalog) ? checkPart(analysis) : [NO_RATES];
  const [partIssue] = partIssues;
  const stock = partIssue ? null : checkStock(analysis, offers);

  const materials = new Map<string, OptionMaterial>();
  for (const offer of offers) {
    const { id, category, name, grade, description } = offer.material;
    if (!materials.has(id))
      materials.set(id, { id, category, name, grade, description, stock: [] });
    const common = {
      id: offer.stock.id,
      label: offer.stock.label,
      issue: partIssue ?? stock?.issuesByStockId.get(offer.stock.id)?.[0] ?? null,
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
    blocked: stock?.blocked ?? partIssues,
    materials: [...materials.values()],
    services: catalog.services.map((offer) => {
      const { id, kind, name, description, options, preselected } = offer.service;
      const issue = partIssue ?? checkServiceForPart(analysis, offer);
      return { id, kind, name, description, options, preselected, issue };
    }),
  };
}
