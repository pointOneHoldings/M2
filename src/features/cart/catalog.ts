/** Turns the ids in a configuration into words, and into what shipping needs to know. */
import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { PartConfiguration } from "@/contracts/configuration";
import { db, materials, services, sheetStock, tubeStock, type Queryable } from "@/db";

export type StockInfo = {
  material: string;
  /** The thickness or tube size, as customers know it. */
  label: string;
  thicknessIn: number;
  densityLbPerCuIn: number;
};

export type DescribedConfiguration = { stock: StockInfo; services: string[]; description: string };

/** Answers in the same order as the configurations. */
export async function describeConfigurations(
  configurations: PartConfiguration[],
  tx: Queryable = db(),
): Promise<DescribedConfiguration[]> {
  const sheetIds = configurations.flatMap((c) => (c.process === "sheet" ? [c.sheetStockId] : []));
  const tubeIds = configurations.flatMap((c) => (c.process === "tube" ? [c.tubeStockId] : []));
  const serviceIds = configurations.flatMap((c) => c.services.map((s) => s.serviceId));
  const sheets = await tx
    .select()
    .from(sheetStock)
    .innerJoin(materials, eq(materials.id, sheetStock.materialId))
    .where(inArray(sheetStock.id, sheetIds));
  const tubes = await tx
    .select()
    .from(tubeStock)
    .innerJoin(materials, eq(materials.id, tubeStock.materialId))
    .where(inArray(tubeStock.id, tubeIds));
  const chosen = await tx.select().from(services).where(inArray(services.id, serviceIds));

  const stock = new Map<string, StockInfo>();
  const add = (
    id: string,
    label: string,
    thicknessIn: number,
    material: typeof materials.$inferSelect,
  ) =>
    stock.set(id, {
      material: `${material.name} ${material.grade}`,
      label,
      thicknessIn,
      densityLbPerCuIn: material.densityLbPerCuIn,
    });
  for (const row of sheets)
    add(row.sheet_stock.id, row.sheet_stock.label, row.sheet_stock.thicknessIn, row.materials);
  for (const row of tubes)
    add(row.tube_stock.id, row.tube_stock.label, row.tube_stock.wallIn, row.materials);

  return configurations.map((configuration) => {
    const id =
      configuration.process === "sheet" ? configuration.sheetStockId : configuration.tubeStockId;
    const info = stock.get(id);
    if (!info) throw new Error(`Unknown stock ${id}`);
    const names = configuration.services.map(({ serviceId, optionId }) => {
      const service = chosen.find((s) => s.id === serviceId);
      const option = service?.options.find((o) => o.id === optionId);
      return `${service?.name ?? serviceId}${option ? ` (${option.name})` : ""}`;
    });
    const description = [`${info.material}, ${info.label}`, ...names].join(" · ");
    return { stock: info, services: names, description };
  });
}
