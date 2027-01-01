import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Item, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { listMaterials } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Materials" };

export default async function MaterialsPage() {
  await requireAdmin();
  const materials = await listMaterials();
  return (
    <>
      <PageTitle title="Materials">
        <Button render={<Link href="/admin/materials/new" />}>Add material</Button>
      </PageTitle>
      {materials.length === 0 && (
        <Card>
          <CardContent>There are no materials yet.</CardContent>
        </Card>
      )}
      <ItemGroup>
        {materials.map((material) => {
          const stock = [...material.sheets, ...material.tubes].filter(({ active }) => active);
          const unrated = stock.filter(({ hasRate }) => !hasRate).length;
          return (
            <li key={material.id}>
              <Item className="px-6" render={<Link href={`/admin/materials/${material.id}`} />}>
                <ItemTitle>
                  {material.name} {material.grade}
                </ItemTitle>
                <ItemDescription>
                  {material.sheets.length} sheet, {material.tubes.length} tube
                </ItemDescription>
                {unrated > 0 && <Badge variant="outline">{unrated} without a rate</Badge>}
                {!material.active && <Badge variant="outline">Hidden</Badge>}
              </Item>
            </li>
          );
        })}
      </ItemGroup>
    </>
  );
}
