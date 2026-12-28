import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { MaterialForm } from "@/features/admin/catalog/material-form";
import { AddSheetForm, AddTubeForm, StockRow } from "@/features/admin/catalog/stock-forms";
import { listMaterials } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Material" };

export default async function MaterialPage({ params }: PageProps<"/admin/materials/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const materials = await listMaterials();
  const material = materials.find((candidate) => candidate.id === id);
  if (!material) notFound();
  return (
    <>
      <PageTitle title={`${material.name} ${material.grade}`}>
        <Link href="/admin/rates" className="text-sm font-medium text-accent underline">
          Set rates
        </Link>
      </PageTitle>
      <div className="max-w-3xl space-y-6">
        <Card>
          <h2 className="mb-2 text-lg font-semibold">Sheet</h2>
          <ul className="mb-6 divide-y divide-line">
            {material.sheets.map((stock) => (
              <StockRow
                key={stock.id}
                process="sheet"
                stock={stock}
                size={`${stock.thicknessIn} in thick`}
              />
            ))}
          </ul>
          <AddSheetForm materialId={material.id} />
        </Card>
        <Card>
          <h2 className="mb-2 text-lg font-semibold">Tube</h2>
          <ul className="mb-6 divide-y divide-line">
            {material.tubes.map((stock) => (
              <StockRow
                key={stock.id}
                process="tube"
                stock={stock}
                size={
                  stock.profile === "round"
                    ? `Round ${stock.widthIn} in, ${stock.wallIn} wall`
                    : `${stock.widthIn} × ${stock.heightIn} in, ${stock.wallIn} wall`
                }
              />
            ))}
          </ul>
          <AddTubeForm materialId={material.id} />
        </Card>
        <Card>
          <h2 className="mb-4 text-lg font-semibold">Details</h2>
          <MaterialForm
            material={material}
            categories={[...new Set(materials.map(({ category }) => category))]}
          />
        </Card>
      </div>
    </>
  );
}
