import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { cadResponseSchema } from "@/contracts/cad";
import { customQuoteRequests, db, files, parts, sheetStock, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import { GET as getPreview } from "@/app/api/parts/[partId]/preview/[kind]/route";
import { POST as postPrice } from "@/app/api/parts/[partId]/price/route";
import { removePart, renamePart } from "@/features/parts/actions";
import { getCurrentUser, type CurrentUser } from "@/server/session";
import flat from "../../../contracts/cad-reader/examples/response.flat-dxf.json";
import unsupported from "../../../contracts/cad-reader/examples/response.unsupported-step.json";
import { emptyDatabase } from "../../../tests/empty-database";
import { requestCustomQuote } from "@/features/custom-quotes/request-action";
import { saveChoices } from "./actions";

vi.mock("next/cache");
vi.mock("@/server/session", async (original) => ({
  ...(await original<typeof import("@/server/session")>()),
  getCurrentUser: vi.fn(),
}));

const analyzedAt = new Date("2026-01-02T03:04:05.678Z");
let owner: CurrentUser;
let stranger: CurrentUser;
let sheetStockId: string;

async function newUser(): Promise<CurrentUser> {
  const id = crypto.randomUUID();
  const email = `${id}@example.com`;
  await db().insert(user).values({ id, name: "Test", email });
  return { id, name: "Test", email, isGuest: false, isAdmin: false, signedInAt: new Date() };
}

const signInAs = (current: CurrentUser | null) =>
  vi.mocked(getCurrentUser).mockResolvedValue(current);

async function newPart(sample: unknown = flat) {
  const response = cadResponseSchema.parse(sample);
  if (response.status !== "ok") throw new Error("Not a measured sample");
  const file = (purpose: "cad" | "preview_svg") => ({
    ownerId: owner.id,
    name: "plate",
    purpose,
    storageKey: crypto.randomUUID(),
    contentType: "x/y",
  });
  const [source, svg] = await db()
    .insert(files)
    .values([file("cad"), file("preview_svg")])
    .returning();
  const [part] = await db()
    .insert(parts)
    .values({
      ownerId: owner.id,
      name: "plate",
      format: "dxf",
      status: "ready",
      sourceFileId: source.id,
      svgFileId: svg.id,
      analysis: response.analysis,
      analyzedAt,
    })
    .returning();
  return part;
}

const configuration = () => ({
  process: "sheet" as const,
  sheetStockId,
  bends: null,
  services: [],
});
const contact = { contactName: "Sam", contactEmail: "sam@example.com", message: "" };
const read = async (id: string) => (await db().select().from(parts).where(eq(parts.id, id)))[0];

beforeAll(async () => {
  await emptyDatabase();
  await seedCatalog(db());
  [{ id: sheetStockId }] = await db().select({ id: sheetStock.id }).from(sheetStock);
});
afterAll(emptyDatabase);

beforeEach(async () => {
  [owner, stranger] = [await newUser(), await newUser()];
  signInAs(owner);
});

test("only the owner can save choices, rename or remove a part", async () => {
  const { id } = await newPart();
  signInAs(stranger);
  await saveChoices(id, configuration());
  await removePart(id);
  expect(await renamePart(id, "stolen")).toHaveProperty("error");
  expect(await read(id)).toMatchObject({ name: "plate", configuration: null, archivedAt: null });

  signInAs(owner);
  await saveChoices(id, configuration());
  expect(await renamePart(id, "bracket")).toEqual({});
  await removePart(id);
  expect(await read(id)).toMatchObject({
    name: "bracket",
    configuration: configuration(),
    archivedAt: expect.any(Date),
  });
});

test("a price is only given to the owner, for the size on their screen", async () => {
  const { id } = await newPart();
  const ask = async (measuredAt: Date) => {
    const body = {
      configuration: configuration(),
      quantity: 2,
      measuredAt: measuredAt.toISOString(),
    };
    const response = await postPrice(
      new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }),
      { params: Promise.resolve({ partId: id }) },
    );
    return response.json();
  };
  expect(await ask(analyzedAt)).toMatchObject({ status: "priced", quantity: 2 });
  expect(await ask(new Date(0))).toMatchObject({
    status: "unavailable",
    issues: [{ code: "not_analyzed" }],
  });
  signInAs(stranger);
  expect(await ask(analyzedAt)).toMatchObject({ status: "unavailable" });
});

test("previews open for the owner and an admin who signed in lately", async () => {
  const { id } = await newPart();
  const status = async () => {
    const params = Promise.resolve({ partId: id, kind: "svg" });
    return (await getPreview(new Request("http://localhost"), { params })).status;
  };
  const admin = { ...stranger, isAdmin: true };
  expect(await status()).toBe(302);
  signInAs(null);
  expect(await status()).toBe(404);
  signInAs(stranger);
  expect(await status()).toBe(404);
  signInAs(admin);
  expect(await status()).toBe(302);
  signInAs({ ...admin, signedInAt: new Date(0) });
  expect(await status()).toBe(404);
});

test("a custom quote request says why, and sending it twice makes one", async () => {
  const { id: partId } = await newPart(unsupported);
  const input = { partId, configuration: null, quantity: 5, ...contact };
  const [first, second] = await Promise.all([requestCustomQuote(input), requestCustomQuote(input)]);
  expect(first).toHaveProperty("requestId");
  expect(second).toEqual(first);
  const requests = await db()
    .select()
    .from(customQuoteRequests)
    .where(eq(customQuoteRequests.partId, partId));
  expect(requests).toMatchObject([
    { ownerId: owner.id, quantity: 5, reasons: [expect.stringContaining("solid block")] },
  ]);

  // Once it's settled, the customer can ask about the part again.
  await db()
    .update(customQuoteRequests)
    .set({ status: "declined" })
    .where(eq(customQuoteRequests.partId, partId));
  expect(await requestCustomQuote(input)).not.toEqual(first);
});

test("nobody can ask about someone else's part", async () => {
  const { id: partId } = await newPart();
  signInAs(stranger);
  const input = { partId, configuration: null, quantity: 1, ...contact };
  expect(await requestCustomQuote(input)).toHaveProperty("error");
});

test("a request waits until the part is measured, and works for a file nobody could read", async () => {
  const { id: partId } = await newPart();
  const input = { partId, configuration: null, quantity: 1, ...contact };
  const setStatus = (status: "analyzing" | "failed") =>
    db().update(parts).set({ status, analysisStartedAt: new Date() }).where(eq(parts.id, partId));
  await setStatus("analyzing");
  expect(await requestCustomQuote(input)).toEqual({
    error: expect.stringContaining("still measuring"),
  });
  await setStatus("failed");
  expect(await requestCustomQuote(input)).toHaveProperty("requestId");
});
