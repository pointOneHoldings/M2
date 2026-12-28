import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { partAnalysisSchema } from "@/contracts/cad";
import { customQuoteRequests, db, files, parts, quotes, user } from "@/db";
import { seedCatalog } from "@/db/seed";
import unsupported from "../../../contracts/cad-reader/examples/response.unsupported-step.json";
import { emptyDatabase } from "../../../tests/empty-database";
import { answerSchema, type Answer } from "./schema";
import {
  answerRequest,
  countOpenRequests,
  declineRequest,
  getMyRequest,
  listRequests,
  saveNote,
  versionOf,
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
  answer = {
    description: "Titanium grade 5, 1/4 in",
    quantity: 5,
    unitPriceCents: 1234,
    shippingCents: 9900,
    unitWeightLb: 2.5,
    unitSizeIn: [10, 4, 0.25],
    productionDays: 7,
    validDays: 14,
    reply: "Includes welding",
    seen: versionOf(request, part),
  };
});

/** What an admin who opens the page now is looking at. */
async function seenNow() {
  const [row] = await db()
    .select({ request: customQuoteRequests, part: parts })
    .from(customQuoteRequests)
    .innerJoin(parts, eq(parts.id, customQuoteRequests.partId));
  return versionOf(row.request, row.part);
}

afterAll(emptyDatabase);

test("an answer gives the customer a price to buy, and can be replaced", async () => {
  expect(await countOpenRequests()).toBe(1);
  expect(await getMyRequest(requestId, "owner")).toMatchObject({ status: "new", quote: null });
  expect(await answerRequest(requestId, answer)).toEqual({
    sent: { email: "sam@example.com", partName: "Bracket", seen: await seenNow() },
  });
  const mine = await getMyRequest(requestId, "owner");
  expect(mine).toMatchObject({
    status: "answered",
    reply: "Includes welding",
    quote: {
      totalCents: 6170,
      shippingCents: 9900,
      included: "Titanium grade 5, 1/4 in",
      expired: false,
      productionDays: 7,
    },
  });
  expect(mine).not.toHaveProperty("adminNote");
  expect(await getMyRequest(requestId, "someone else")).toBeNull();
  expect(await countOpenRequests()).toBe(0);

  // A second admin still has the old page open.
  expect(await answerRequest(requestId, answer)).toHaveProperty("error");
  await answerRequest(requestId, { ...answer, unitPriceCents: 1000, seen: await seenNow() });
  expect((await getMyRequest(requestId, "owner"))?.quote?.totalCents).toBe(5000);
  expect(await db().select().from(quotes)).toHaveLength(2);
  expect(await declineRequest(requestId, { reply: "No", seen: await seenNow() })).toEqual({
    error: "This request has already been answered",
  });
});

test("a part measured again since the page was opened isn't priced", async () => {
  await db().update(parts).set({ analyzedAt: new Date() }).where(eq(parts.id, partId));
  expect(await answerRequest(requestId, answer)).toHaveProperty("error");
  expect(await db().select().from(quotes)).toHaveLength(0);
});

test("the customer sees why we declined", async () => {
  await declineRequest(requestId, { reply: "Too thick for our laser", seen: answer.seen });
  expect(await getMyRequest(requestId, "owner")).toMatchObject({
    status: "declined",
    reply: "Too thick for our laser",
    quote: null,
  });
});

test("a note marks a new request as in review, but doesn't reopen an old one", async () => {
  await saveNote(requestId, "Ask about the radius");
  expect((await listRequests("open"))[0].status).toBe("in_review");
  // So an answer being written when the note was saved can still be sent.
  expect(await seenNow()).toBe(answer.seen);
  await declineRequest(requestId, { reply: "No", seen: await seenNow() });
  await saveNote(requestId, "Too thick");
  expect(await answerRequest(requestId, answer)).toHaveProperty("error");
  expect((await listRequests("declined"))[0].status).toBe("declined");
});

test("the form accepts numbers as people write them", () => {
  const form = {
    description: " Mild steel ",
    quantity: "1,000",
    unitPrice: "$12.50",
    shipping: "",
    unitWeightLb: "1.5",
    length: "2",
    width: "10",
    height: "0.25",
    productionDays: "5",
    validDays: "30",
    reply: "",
    seen: "x",
  };
  expect(answerSchema.parse(form)).toMatchObject({
    description: "Mild steel",
    quantity: 1000,
    unitPriceCents: 1250,
    shippingCents: null,
    unitSizeIn: [10, 2, 0.25],
  });
  expect(answerSchema.parse({ ...form, shipping: "0" }).shippingCents).toBe(0);
  for (const missing of ["description", "unitPrice", "unitWeightLb", "height"])
    expect(answerSchema.safeParse({ ...form, [missing]: "" }).success).toBe(false);
});
