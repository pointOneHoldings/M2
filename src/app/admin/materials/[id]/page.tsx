import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TextLink } from "@/components/text-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
        <TextLink href="/admin/rates" className="text-sm font-medium">
          Set rates
        </TextLink>
      </PageTitle>
      <div className="max-w-3xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Sheet</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="mb-6 divide-y">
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
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Tube</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="mb-6 divide-y">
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
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <MaterialForm
              material={material}
              categories={[...new Set(materials.map(({ category }) => category))]}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
