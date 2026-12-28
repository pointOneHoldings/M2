import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { partAnalysisSchema } from "@/contracts/cad";
import { customQuoteRequests, db, files, parts, quotes, sheetStock, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import unsupported from "../../../contracts/cad-reader/examples/response.unsupported-step.json";
import { emptyDatabase } from "../../../tests/empty-database";
import { parseAnswer, type Answer } from "./schema";
import {
  answerRequest,
  countOpenRequests,
  declineRequest,
  getMyRequest,
  listRequests,
  saveNote,
} from "./store";

const analyzedAt = new Date("2026-01-02T03:04:05.678Z");
let requestId: string;
let partId: string;
let answer: Answer;

beforeEach(async () => {
  await emptyDatabase();
  await seedCatalog(db());
  await db().insert(user).values({ id: "owner", name: "Owner", email: "owner@example.com" });
  const [file] = await db()
    .insert(files)
    .values({ ownerId: "owner", name: "a.step", purpose: "cad", storageKey: "k", contentType: "x" })
    .returning();
  const [part] = await db()
    .insert(parts)
    .values({
      ownerId: "owner",
      name: "Bracket",
      format: "step",
      sourceFileId: file.id,
      status: "ready",
      analysis: partAnalysisSchema.parse(unsupported.analysis),
      analyzedAt,
    })
    .returning();
  partId = part.id;
  const [request] = await db()
    .insert(customQuoteRequests)
    .values({
      ownerId: "owner",
      partId,
      quantity: 5,
      contactName: "Sam",
      contactEmail: "sam@example.com",
    })
    .returning();
  requestId = request.id;
  const [stock] = await db().select().from(sheetStock);
  answer = {
    configuration: { process: "sheet", sheetStockId: stock.id, bends: null, services: [] },
    quantity: 5,
    unitPriceCents: 1234,
    productionDays: 7,
    validDays: 14,
    message: "",
    analyzedAt: analyzedAt.toISOString(),
  };
});
afterAll(emptyDatabase);

test("an answer gives the customer a price to buy, and can be replaced", async () => {
  expect(await countOpenRequests()).toBe(1);
  expect(await getMyRequest(requestId, "owner")).toMatchObject({ status: "new", quote: null });
  expect(await answerRequest(requestId, answer)).toEqual({
    sent: { email: "sam@example.com", partName: "Bracket" },
  });
  const mine = await getMyRequest(requestId, "owner");
  expect(mine).toMatchObject({
    status: "answered",
    quote: { totalCents: 6170, expired: false, productionDays: 7 },
  });
  expect(mine).not.toHaveProperty("adminNote");
  expect(await getMyRequest(requestId, "someone else")).toBeNull();
  expect(await countOpenRequests()).toBe(0);

  await answerRequest(requestId, { ...answer, unitPriceCents: 1000 });
  expect((await getMyRequest(requestId, "owner"))?.quote?.totalCents).toBe(5000);
  expect(await db().select().from(quotes)).toHaveLength(2);
  expect(await declineRequest(requestId)).toHaveProperty("error");
});

test("a part measured again since the page was opened isn't priced", async () => {
  await db().update(parts).set({ analyzedAt: new Date() }).where(eq(parts.id, partId));
  expect(await answerRequest(requestId, answer)).toHaveProperty("error");
  expect(await db().select().from(quotes)).toHaveLength(0);
});

test("an answer needs real materials, services and options", async () => {
  const configured = (changes: object) =>
    answerRequest(requestId, {
      ...answer,
      configuration: { ...answer.configuration, ...changes } as Answer["configuration"],
    });
  expect(await configured({ sheetStockId: crypto.randomUUID() })).toHaveProperty("error");
  expect(await configured({ services: [{ serviceId: "welding", optionId: null }] })).toHaveProperty(
    "error",
  );
  expect(
    await configured({ services: [{ serviceId: "powder-coat", optionId: null }] }),
  ).toHaveProperty("error");
  expect(
    await answerRequest(requestId, { ...answer, quantity: 100_000, unitPriceCents: 1e8 }),
  ).toHaveProperty("error");
});

test("a note marks a new request as in review, but doesn't reopen an old one", async () => {
  await saveNote(requestId, "Ask about the radius");
  expect((await listRequests("open"))[0].status).toBe("in_review");
  await declineRequest(requestId);
  await saveNote(requestId, "Too thick");
  expect((await listRequests("declined"))[0].status).toBe("declined");
});

test("the form becomes a configuration", () => {
  const stockId = crypto.randomUUID();
  const form = new FormData();
  for (const [name, value] of [
    ["stock", `sheet:${stockId}`],
    ["quantity", "1,000"],
    ["unitPrice", "$12.50"],
    ["productionDays", "5"],
    ["validDays", "30"],
    ["message", ""],
    ["analyzedAt", "x"],
    ["service", "powder-coat"],
    ["option:powder-coat", "safety-red"],
    ["option:deburring", ""],
    ["bendAngle", "90"],
    ["bendDirection", "up"],
  ])
    form.append(name, value);
  expect(parseAnswer(form)).toMatchObject({
    answer: {
      quantity: 1000,
      unitPriceCents: 1250,
      configuration: {
        process: "sheet",
        sheetStockId: stockId,
        bends: [{ angleDeg: 90, direction: "up" }],
        services: [{ serviceId: "powder-coat", optionId: "safety-red" }],
      },
    },
  });
  form.set("bendAngle", "");
  expect(parseAnswer(form)).toHaveProperty("error");
});
