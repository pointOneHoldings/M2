/** Custom quotes: a person prices what the store couldn't. Callers check who is asking. */
import "server-only";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import {
  customQuoteRequests,
  db,
  files,
  materials,
  parts,
  quotes,
  services,
  sheetStock,
  tubeStock,
} from "@/db";
import { describeConfiguration } from "@/features/pricing";
import type { Answer } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The largest total that fits in the database. */
const MAX_TOTAL_CENTS = 2_147_483_647;

export const REQUEST_TABS = {
  open: { label: "To answer", statuses: ["new", "in_review"] },
  answered: { label: "Answered", statuses: ["answered"] },
  declined: { label: "Declined", statuses: ["declined"] },
} as const;
export type RequestTab = keyof typeof REQUEST_TABS;

export const STATUS_LABELS = {
  new: "New",
  in_review: "In review",
  answered: "Answered",
  declined: "Declined",
} as const;

export const listRequests = (tab: RequestTab) =>
  db()
    .select({
      id: customQuoteRequests.id,
      status: customQuoteRequests.status,
      partName: parts.name,
      contactName: customQuoteRequests.contactName,
      quantity: customQuoteRequests.quantity,
      createdAt: customQuoteRequests.createdAt,
    })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
    .where(inArray(customQuoteRequests.status, REQUEST_TABS[tab].statuses))
    // The longest wait first, but the latest answers first.
    .orderBy(
      tab === "open" ? asc(customQuoteRequests.createdAt) : desc(customQuoteRequests.updatedAt),
    )
    .limit(200);

export async function countOpenRequests() {
  const [row] = await db()
    .select({ value: count() })
    .from(customQuoteRequests)
    .where(inArray(customQuoteRequests.status, REQUEST_TABS.open.statuses));
  return row.value;
}

/** Everything an admin needs to answer one request. */
export async function getRequest(id: string) {
  const [row] = await db()
    .select({ request: customQuoteRequests, part: parts, quote: quotes })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
    .leftJoin(quotes, eq(quotes.id, customQuoteRequests.quoteId))
    .where(eq(customQuoteRequests.id, id));
  if (!row) return null;
  const { request, part } = row;
  const fileIds = [part.sourceFileId, part.svgFileId].filter((fileId) => fileId !== null);
  const [partFiles, chosen] = await Promise.all([
    db().select().from(files).where(inArray(files.id, fileIds)),
    request.configuration ? describeConfiguration(request.configuration) : null,
  ]);
  return {
    ...row,
    chosen,
    sourceFile: partFiles.find((file) => file.id === part.sourceFileId) ?? null,
    drawing: partFiles.find((file) => file.id === part.svgFileId && file.uploadedAt) ?? null,
  };
}

/** Every material and service that is switched on, whether or not it has a rate. */
export async function listChoices() {
  const byMaterial = [asc(materials.sortOrder), asc(materials.id)];
  const [sheets, tubes, serviceRows] = await Promise.all([
    db()
      .select({ id: sheetStock.id, label: sheetStock.label, material: materials })
      .from(sheetStock)
      .innerJoin(materials, eq(materials.id, sheetStock.materialId))
      .where(and(eq(sheetStock.active, true), eq(materials.active, true)))
      .orderBy(...byMaterial, asc(sheetStock.thicknessIn)),
    db()
      .select({ id: tubeStock.id, label: tubeStock.label, material: materials })
      .from(tubeStock)
      .innerJoin(materials, eq(materials.id, tubeStock.materialId))
      .where(and(eq(tubeStock.active, true), eq(materials.active, true)))
      .orderBy(...byMaterial, asc(tubeStock.profile), asc(tubeStock.widthIn)),
    db()
      .select({ id: services.id, name: services.name, options: services.options })
      .from(services)
      .where(eq(services.active, true))
      .orderBy(asc(services.sortOrder), asc(services.id)),
  ]);
  const stock = (process: "sheet" | "tube", rows: typeof sheets) =>
    rows.map(({ id, label, material }) => ({
      value: `${process}:${id}`,
      group: `${material.name} ${material.grade}, ${process}`,
      label: `${material.name} ${material.grade}, ${label}`,
    }));
  return {
    stock: [...stock("sheet", sheets), ...stock("tube", tubes)],
    services: serviceRows,
  };
}

export type Choices = Awaited<ReturnType<typeof listChoices>>;

type Sent = { email: string; partName: string };

/** Saves the price and links it to the request. Answering again replaces the price on offer. */
export async function answerRequest(
  requestId: string,
  answer: Answer,
): Promise<{ sent: Sent } | { error: string }> {
  const { configuration, quantity, unitPriceCents } = answer;
  const totalCents = unitPriceCents * quantity;
  if (totalCents > MAX_TOTAL_CENTS) return { error: "The total is too large for one order" };

  return db().transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(customQuoteRequests)
      .where(eq(customQuoteRequests.id, requestId))
      .for("update");
    if (!request) return { error: "This request no longer exists" };

    // The lock stops the part being measured again, at another size, until the price is saved.
    const [part] = await tx.select().from(parts).where(eq(parts.id, request.partId)).for("share");
    if (part.status !== "ready" || part.analyzedAt?.toISOString() !== answer.analyzedAt) {
      return { error: "The customer changed this part. Reload the page to see its new size." };
    }

    const [table, stockId] =
      configuration.process === "sheet"
        ? [sheetStock, configuration.sheetStockId]
        : [tubeStock, configuration.tubeStockId];
    const [stock] = await tx.select({ id: table.id }).from(table).where(eq(table.id, stockId));
    if (!stock) return { error: "Choose a material" };
    const offered = await tx.select().from(services).where(eq(services.active, true));
    for (const { serviceId, optionId } of configuration.services) {
      const service = offered.find(({ id }) => id === serviceId);
      if (!service) return { error: "One of the services is no longer offered" };
      if (service.options.length > 0 && !service.options.some(({ id }) => id === optionId))
        return { error: `Choose an option for ${service.name.toLowerCase()}` };
    }

    const [quote] = await tx
      .insert(quotes)
      .values({
        partId: part.id,
        source: "custom",
        configuration,
        quantity,
        unitPriceCents,
        totalCents,
        productionDays: answer.productionDays,
        expiresAt: new Date(Date.now() + answer.validDays * DAY_MS),
      })
      .returning({ id: quotes.id });
    await tx
      .update(customQuoteRequests)
      .set({ status: "answered", quoteId: quote.id })
      .where(eq(customQuoteRequests.id, requestId));
    return { sent: { email: request.contactEmail, partName: part.name } };
  });
}

/** A request that already has a price can't be declined: the customer may be buying it. */
export async function declineRequest(
  requestId: string,
): Promise<{ sent: Sent } | { error: string }> {
  const [declined] = await db()
    .update(customQuoteRequests)
    .set({ status: "declined" })
    .where(
      and(
        eq(customQuoteRequests.id, requestId),
        inArray(customQuoteRequests.status, REQUEST_TABS.open.statuses),
      ),
    )
    .returning({ email: customQuoteRequests.contactEmail, partId: customQuoteRequests.partId });
  if (!declined) return { error: "This request has already been answered" };
  const [part] = await db().select().from(parts).where(eq(parts.id, declined.partId));
  return { sent: { email: declined.email, partName: part.name } };
}

/** Writing a note on a new request also marks it as being worked on. */
export async function saveNote(requestId: string, adminNote: string) {
  await db().transaction(async (tx) => {
    const byId = eq(customQuoteRequests.id, requestId);
    await tx.update(customQuoteRequests).set({ adminNote }).where(byId);
    await tx
      .update(customQuoteRequests)
      .set({ status: "in_review" })
      .where(and(byId, eq(customQuoteRequests.status, "new")));
  });
}

/** What the customer may see of their own request. Never the admin's note. */
export async function getMyRequest(id: string, ownerId: string) {
  const [row] = await db()
    .select({
      status: customQuoteRequests.status,
      partId: customQuoteRequests.partId,
      partName: parts.name,
      quantity: customQuoteRequests.quantity,
      contactEmail: customQuoteRequests.contactEmail,
      reasons: customQuoteRequests.reasons,
      createdAt: customQuoteRequests.createdAt,
      quote: {
        id: quotes.id,
        configuration: quotes.configuration,
        quantity: quotes.quantity,
        unitPriceCents: quotes.unitPriceCents,
        totalCents: quotes.totalCents,
        productionDays: quotes.productionDays,
        expiresAt: quotes.expiresAt,
      },
    })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId))
    .leftJoin(quotes, eq(quotes.id, customQuoteRequests.quoteId))
    .where(and(eq(customQuoteRequests.id, id), eq(customQuoteRequests.ownerId, ownerId)));
  if (!row) return null;
  // A declined request keeps no price on offer.
  const quote = row.status === "answered" ? row.quote : null;
  return {
    ...row,
    quote: quote && {
      ...quote,
      expired: quote.expiresAt <= new Date(),
      chosen: await describeConfiguration(quote.configuration),
    },
  };
}
