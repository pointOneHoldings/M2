import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { QuotedConfiguration } from "@/contracts/configuration";
import { db, materials, services, sheetStock, tubeStock } from "@/db";

/**
 * What was chosen, for people to read: `Mild steel A36, 1/4 in` and `Powder coat (Red)`. A
 * custom quote's whole description comes back as the material.
 */
export async function describeConfiguration(
  configuration: QuotedConfiguration,
): Promise<{ material: string; services: string[] }> {
  if (configuration.process === "custom")
    return { material: configuration.description, services: [] };
  const [table, stockId] =
    configuration.process === "sheet"
      ? [sheetStock, configuration.sheetStockId]
      : [tubeStock, configuration.tubeStockId];
  const chosen = configuration.services;
  const [[stock], serviceRows] = await Promise.all([
    db()
      .select({ name: materials.name, grade: materials.grade, label: table.label })
      .from(table)
      .innerJoin(materials, eq(materials.id, table.materialId))
      .where(eq(table.id, stockId)),
    chosen.length > 0
      ? db()
          .select()
          .from(services)
          .where(
            inArray(
              services.id,
              chosen.map(({ serviceId }) => serviceId),
            ),
          )
      : [],
  ]);
  return {
    material: stock ? `${stock.name} ${stock.grade}, ${stock.label}` : "Unknown material",
    services: chosen.map(({ serviceId, optionId }) => {
      const service = serviceRows.find(({ id }) => id === serviceId);
      const option = service?.options.find(({ id }) => id === optionId);
      return `${service?.name ?? serviceId}${optionId ? ` (${option?.name ?? optionId})` : ""}`;
    }),
  };
}
