import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { MaterialForm } from "@/features/admin/catalog/material-form";
import { listMaterials } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Add material" };

export default async function NewMaterialPage() {
  await requireAdmin();
  const materials = await listMaterials();
  return (
    <>
      <PageTitle title="Add material" />
      <Card className="max-w-3xl">
        <CardContent>
          <MaterialForm
            categories={[...new Set(materials.map(({ category }) => category))]}
            nextPosition={Math.max(-1, ...materials.map(({ sortOrder }) => sortOrder)) + 1}
          />
        </CardContent>
      </Card>
    </>
  );
}
