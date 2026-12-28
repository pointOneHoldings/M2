/**
 * A starter catalog so the store works before the real numbers arrive.
 *
 * EVERY RATE AND LIMIT HERE IS A PLACEHOLDER. They only need to look plausible.
 */
import type { Database } from ".";
import {
  materials,
  rateCards,
  serviceRates,
  services,
  sheetRates,
  sheetStock,
  shippingRates,
  tubeRates,
  tubeStock,
} from "./schema";

const MATERIALS = [
  ["steel-a36", "Steel", "Mild steel", "A36", "Strong, weldable and the lowest cost.", 0.284, 1],
  [
    "stainless-304",
    "Stainless steel",
    "Stainless steel",
    "304",
    "Resists rust without a coating.",
    0.289,
    2.8,
  ],
  ["aluminum-5052", "Aluminum", "Aluminum", "5052-H32", "Light, and bends well.", 0.097, 1.9],
  [
    "aluminum-6061",
    "Aluminum",
    "Aluminum",
    "6061-T6",
    "Light and stiff. Cracks when bent.",
    0.098,
    2.1,
  ],
] as const;

const SHEETS = [
  [0.06, "0.060 in"],
  [0.12, "0.120 in"],
  [0.1875, "3/16 in"],
  [0.25, "1/4 in"],
  [0.375, "3/8 in"],
  [0.5, "1/2 in"],
] as const;

const TUBES = [
  ["square", 1, 1, 0.065],
  ["square", 2, 2, 0.12],
  ["square", 4, 4, 0.25],
  ["rect", 2, 1, 0.12],
  ["rect", 4, 2, 0.12],
  ["round", 1.5, 1.5, 0.12],
  ["round", 3, 3, 0.12],
] as const;

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/** Does nothing if there is any rate card. Returns whether it added the catalog. */
export async function seedCatalog(db: Database) {
  return db.transaction(async (tx) => {
    // Waits for another seed that's running, so two can't both find the table empty.
    await tx.execute("lock table rate_cards in share row exclusive mode");
    if ((await tx.select().from(rateCards).limit(1)).length > 0) return false;

    const [card] = await tx
      .insert(rateCards)
      .values({
        note: "Placeholder rates",
        placeholder: true,
        activeFrom: new Date(),
        margin: 0.3,
        wasteFactor: 1.38,
        minOrderCents: 2900,
        reviewOrderCents: 250_000,
        quantityDiscounts: [],
        productionDays: 5,
      })
      .returning();

    await tx.insert(materials).values(
      MATERIALS.map(([id, category, name, grade, description, densityLbPerCuIn], sortOrder) => ({
        id,
        category,
        name,
        grade,
        description,
        densityLbPerCuIn,
        sortOrder,
      })),
    );

    for (const [materialId, , , , , , costFactor] of MATERIALS) {
      const sheets = await tx
        .insert(sheetStock)
        .values(SHEETS.map(([thicknessIn, label]) => ({ materialId, thicknessIn, label })))
        .returning();
      await tx.insert(sheetRates).values(
        sheets.map(({ id, thicknessIn }) => {
          const bendable = materialId !== "aluminum-6061" && thicknessIn <= 0.25;
          return {
            rateCardId: card.id,
            sheetStockId: id,
            materialPerSqFt: round(28.6 * thicknessIn * costFactor),
            cutPerIn: round(0.12 * thicknessIn),
            cutStart: round(0.4 * thicknessIn),
            setup: 15,
            bendEach: bendable ? 2 : null,
            bendSetup: bendable ? 10 : 0,
            maxLengthIn: 154,
            maxWidthIn: 70,
            minLengthIn: 1,
            minWidthIn: 0.375,
            minHoleIn: round(Math.max(0.06, thicknessIn / 2)),
            maxBendLengthIn: bendable ? 120 : null,
            maxBendAngleDeg: bendable ? 135 : null,
            maxBendRadiusIn: bendable ? 1 : null,
            minFlangeIn: bendable ? round(Math.max(0.3, thicknessIn * 5)) : null,
            minCutoutToBendIn: bendable ? round(Math.max(0.25, thicknessIn * 4)) : null,
          };
        }),
      );

      if (materialId === "aluminum-5052") continue;
      const tubes = await tx
        .insert(tubeStock)
        .values(
          TUBES.map(([profile, widthIn, heightIn, wallIn]) => ({
            materialId,
            profile,
            widthIn,
            heightIn,
            wallIn,
            label:
              profile === "round"
                ? `${widthIn} in round, ${wallIn} in wall`
                : `${widthIn} × ${heightIn} in, ${wallIn} in wall`,
          })),
        )
        .returning();
      await tx.insert(tubeRates).values(
        tubes.map(({ id, widthIn, heightIn, wallIn }) => ({
          rateCardId: card.id,
          tubeStockId: id,
          materialPerFt: round((widthIn + heightIn) * wallIn * 8 * costFactor),
          cutPerIn: round(0.2 * wallIn),
          cutStart: round(0.6 * wallIn),
          setup: 20,
          maxLengthIn: 240,
          minLengthIn: 2,
          minHoleIn: round(Math.max(0.06, wallIn)),
        })),
      );
    }

    await tx.insert(services).values([
      {
        id: "deburring",
        kind: "finish",
        name: "Deburring",
        preselected: true,
        sortOrder: 0,
        description: "Removes sharp edges left by cutting.",
        partKinds: ["flat", "bent", "tube"],
      },
      {
        id: "powder-coat",
        kind: "finish",
        name: "Powder coat",
        sortOrder: 1,
        description: "A tough baked-on color.",
        partKinds: ["flat", "bent", "tube"],
        options: [
          { id: "matte-black", name: "Matte black", hex: "#1c1c1c" },
          { id: "gloss-white", name: "Gloss white", hex: "#f7f7f5" },
          { id: "safety-red", name: "Red", hex: "#b3261e" },
        ],
      },
    ]);
    await tx.insert(serviceRates).values([
      { rateCardId: card.id, serviceId: "deburring", perPart: 0.25 },
      {
        rateCardId: card.id,
        serviceId: "powder-coat",
        setup: 35,
        perPart: 2,
        perSqFt: 4,
        extraDays: 4,
      },
    ]);
    await tx.insert(shippingRates).values([
      {
        rateCardId: card.id,
        name: "Ground",
        carrier: "UPS",
        baseCents: 1200,
        perLbCents: 60,
        minDays: 2,
        maxDays: 5,
        maxWeightLb: 150,
        maxLengthIn: 108,
        maxLengthPlusGirthIn: 165,
      },
    ]);
    return true;
  });
}
