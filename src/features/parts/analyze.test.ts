import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { cadResponseSchema, type CadRequest, type CadResponse } from "@/contracts/cad";
import { customQuoteRequests, db, files, parts, sheetStock, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { saveQuote } from "@/features/pricing";
import { readCadFile } from "@/server/cad-reader";
import { startUpload } from "@/server/files";
import { moveGuestData } from "@/server/guests";
import { localStorage } from "@/server/storage";
import flat from "../../../contracts/cad-reader/examples/response.flat-dxf.json";
import unreadable from "../../../contracts/cad-reader/examples/response.error.json";
import { emptyDatabase } from "../../../tests/empty-database";
import { analyzePart } from "./analyze";
import { getPart, listParts } from "./queries";

vi.mock("@/server/cad-reader");
const reader = vi.mocked(readCadFile);

const put = (url: string, text: string) => {
  const grant = localStorage()!.verify("put", new URL(url).searchParams.get("token"))!;
  return localStorage()!.write(grant.key, new Blob([text]).stream() as never, grant.maxBytes);
};

/** Stores both previews and answers like the real reader. */
async function readsFlatPart(request: Omit<CadRequest, "contractVersion">): Promise<CadResponse> {
  await put(request.previews.glb.url, "glb");
  await put(request.previews.svg.url, "svg");
  const response = cadResponseSchema.parse(flat);
  if (response.status === "ok" && request.unitsOverride)
    response.analysis.units = { used: request.unitsOverride, source: "override" };
  return response;
}

async function newOwner() {
  const id = crypto.randomUUID();
  await db()
    .insert(user)
    .values({ id, name: "Test", email: `${id}@example.com` });
  return id;
}

async function newPart(ownerId: string, { uploaded = true } = {}) {
  const { file, upload } = await startUpload({ ownerId, name: "plate.dxf", extension: "dxf" });
  if (uploaded) await put(upload.url, "a drawing");
  const [part] = await db()
    .insert(parts)
    .values({ ownerId, name: "plate", format: "dxf", sourceFileId: file.id })
    .returning();
  return part;
}

const previewsOf = async (ownerId: string) =>
  (await db().select().from(files).where(eq(files.ownerId, ownerId)))
    .filter((file) => file.purpose !== "cad")
    .map((file) => file.id)
    .sort();

afterAll(emptyDatabase);

let ownerId: string;
beforeEach(async () => {
  reader.mockReset().mockImplementation(readsFlatPart);
  ownerId = await newOwner();
});

test("measures an uploaded file once and keeps its previews", async () => {
  const { id: partId } = await newPart(ownerId);
  const part = await analyzePart({ partId, ownerId });
  expect(part).toMatchObject({ status: "ready", analysis: { kind: "flat" } });
  expect(part).toMatchObject({ glbUrl: expect.stringContaining(partId) });
  await analyzePart({ partId, ownerId });
  await analyzePart({ partId, ownerId, units: "in" });
  expect(reader).toHaveBeenCalledTimes(1);
  expect(await previewsOf(ownerId)).toHaveLength(2);
});

test("says when the file never arrived, and hides the part from the library", async () => {
  const { id: partId } = await newPart(ownerId, { uploaded: false });
  expect(await analyzePart({ partId, ownerId })).toBe("not_uploaded");
  expect(await listParts({ ownerId, search: "", page: 1 })).toEqual({ parts: [], total: 0 });
});

test("another customer can't analyze or see the part", async () => {
  const { id: partId } = await newPart(ownerId);
  expect(await analyzePart({ partId, ownerId: await newOwner() })).toBe("not_found");
  expect(reader).not.toHaveBeenCalled();
});

test("new units measure the file again and replace the previews", async () => {
  const { id: partId } = await newPart(ownerId);
  await analyzePart({ partId, ownerId });
  const before = await previewsOf(ownerId);
  const part = await analyzePart({ partId, ownerId, units: "mm" });
  expect(part).toMatchObject({ analysis: { units: { used: "mm", source: "override" } } });
  const after = await previewsOf(ownerId);
  expect(after).toHaveLength(2);
  expect(after).not.toEqual(before);
});

test("units can't change once the part has a price", async () => {
  const { id: partId } = await newPart(ownerId);
  await analyzePart({ partId, ownerId });
  await seedCatalog(db());
  const [stock] = await db().select().from(sheetStock);
  const quote = await saveQuote({
    partId,
    ownerId,
    configuration: { process: "sheet", sheetStockId: stock.id, bends: null, services: [] },
    quantity: 1,
  });
  expect(quote).toHaveProperty("quote");
  expect(await analyzePart({ partId, ownerId, units: "mm" })).toBe("already_quoted");
  expect(reader).toHaveBeenCalledTimes(1);
});

test("units can't change while someone is working on a custom quote", async () => {
  const { id: partId } = await newPart(ownerId);
  await analyzePart({ partId, ownerId });
  const [request] = await db()
    .insert(customQuoteRequests)
    .values({ ownerId, partId, quantity: 1, contactName: "Test", contactEmail: "a@example.com" })
    .returning();
  expect(await analyzePart({ partId, ownerId, units: "mm" })).toBe("quote_requested");
  await db()
    .update(customQuoteRequests)
    .set({ status: "declined" })
    .where(eq(customQuoteRequests.id, request.id));
  expect(await analyzePart({ partId, ownerId, units: "mm" })).toMatchObject({ status: "ready" });
});

test("a failed attempt to change the units leaves the part as it was", async () => {
  const { id: partId } = await newPart(ownerId);
  const before = await analyzePart({ partId, ownerId });
  reader.mockResolvedValue(cadResponseSchema.parse(unreadable));
  expect(await analyzePart({ partId, ownerId, units: "mm" })).toBe("units_failed");
  expect(await getPart({ partId, ownerId })).toEqual(before);
  expect(await previewsOf(ownerId)).toHaveLength(2);
  const [row] = await db().select().from(parts).where(eq(parts.id, partId));
  expect(row.unitsOverride).toBeNull();
});

test("signing in while the file is being read keeps the result", async () => {
  const account = await newOwner();
  const { id: partId } = await newPart(ownerId);
  reader.mockImplementation(async (request) => {
    await moveGuestData({ guestId: ownerId, userId: account });
    return readsFlatPart(request);
  });
  await analyzePart({ partId, ownerId });
  expect(await getPart({ partId, ownerId: account })).toMatchObject({
    status: "ready",
    glbUrl: expect.any(String),
    svgUrl: expect.any(String),
  });
});

test("our own faults aren't blamed on the customer's file", async () => {
  reader.mockResolvedValue({
    contractVersion: 1,
    readerVersion: "0.1.0",
    status: "error",
    error: { code: "unauthorized", message: "Bad bearer token", retryable: false },
  });
  const { id: partId } = await newPart(ownerId);
  expect(await analyzePart({ partId, ownerId })).toMatchObject({
    status: "failed",
    error: { message: "We couldn't read this file just now. Please try again.", retryable: true },
  });
});

test("an unreadable file fails with the reader's reason and leaves no previews", async () => {
  reader.mockResolvedValue(cadResponseSchema.parse(unreadable));
  const { id: partId } = await newPart(ownerId);
  const part = await analyzePart({ partId, ownerId });
  expect(part).toMatchObject({ status: "failed", error: { retryable: false } });
  expect(await previewsOf(ownerId)).toEqual([]);
});

test("only one of two requests at once does the work", async () => {
  const { id: partId } = await newPart(ownerId);
  await Promise.all([analyzePart({ partId, ownerId }), analyzePart({ partId, ownerId })]);
  expect(reader).toHaveBeenCalledTimes(1);
});

test("an analysis that was cut off can be tried again, and its late answer is ignored", async () => {
  const { id: partId } = await newPart(ownerId);
  let finishFirst = () => {};
  reader.mockImplementationOnce(async (request) => {
    await new Promise<void>((resolve) => (finishFirst = resolve));
    const response = await readsFlatPart(request);
    return { ...response, readerVersion: "late" };
  });
  const first = analyzePart({ partId, ownerId });
  await vi.waitFor(() => expect(reader).toHaveBeenCalledTimes(1));
  await db()
    .update(parts)
    .set({ analysisStartedAt: new Date(Date.now() - 10 * 60_000) })
    .where(eq(parts.id, partId));

  expect(await analyzePart({ partId, ownerId })).toMatchObject({ status: "ready" });
  finishFirst();
  expect(await first).toMatchObject({ status: "ready" });
  const [saved] = await db().select().from(parts).where(eq(parts.id, partId));
  expect(saved.readerVersion).toBe("0.1.0");
  expect(await previewsOf(ownerId)).toEqual([saved.glbFileId, saved.svgFileId].sort());
});
