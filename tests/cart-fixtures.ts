import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { partAnalysisSchema, type PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import { cartItems, carts, db, files, parts, quotes, rateCards, sheetStock } from "@/db";
import { testEnv } from "./test-env";
import flat from "../contracts/cad-reader/examples/response.flat-dxf.json" with { type: "json" };

export const flatAnalysis = partAnalysisSchema.parse(flat.analysis);

/** A measured flat part, as if it had been uploaded a minute ago. */
export async function addMeasuredPart(
  ownerId: string,
  name = "plate",
  analysis: PartAnalysis = flatAnalysis,
) {
  const [file] = await db()
    .insert(files)
    .values({
      ownerId,
      name: `${name}.dxf`,
      purpose: "cad",
      storageKey: `cad/${crypto.randomUUID()}.dxf`,
      contentType: "application/octet-stream",
    })
    .returning();
  const [part] = await db()
    .insert(parts)
    .values({
      ownerId,
      name,
      format: "dxf",
      status: "ready",
      sourceFileId: file.id,
      analysis,
      analyzedAt: new Date(Date.now() - 60_000),
    })
    .returning();
  return part;
}

/** Quarter-inch mild steel with deburring. */
export async function steelPlate(): Promise<PartConfiguration> {
  const [stock] = await db()
    .select()
    .from(sheetStock)
    .where(and(eq(sheetStock.materialId, "steel-a36"), eq(sheetStock.thicknessIn, 0.25)));
  return {
    process: "sheet",
    sheetStockId: stock.id,
    bends: null,
    services: [{ serviceId: "deburring", optionId: null }],
  };
}

/** Something to download, where the local storage keeps it. */
async function localFile(key: string) {
  const file = path.join(testEnv.LOCAL_STORAGE_DIR, key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "sample");
}

/** Puts a part in the cart at $30 each, without going through the configurator. */
export async function addToCartDirectly(ownerId: string, name: string, quantity: number) {
  const part = await addMeasuredPart(ownerId, name);
  const [file] = await db().select().from(files).where(eq(files.id, part.sourceFileId));
  await localFile(file.storageKey);
  const [card] = await db().select().from(rateCards);
  const [quote] = await db()
    .insert(quotes)
    .values({
      partId: part.id,
      rateCardId: card.id,
      configuration: await steelPlate(),
      analysis: flatAnalysis,
      unitWeightLb: 6.66,
      unitSizeIn: [12, 8, 0.25],
      quantity,
      unitPriceCents: 3000,
      totalCents: 3000 * quantity,
      productionDays: 5,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    })
    .returning();
  await db().insert(carts).values({ ownerId }).onConflictDoNothing();
  const [cart] = await db().select().from(carts).where(eq(carts.ownerId, ownerId));
  await db().insert(cartItems).values({ cartId: cart.id, quoteId: quote.id });
}
