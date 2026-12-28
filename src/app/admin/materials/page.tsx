import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";
import { listMaterials } from "@/features/admin/catalog/store";
import { Badge, PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Materials" };

export default async function MaterialsPage() {
  await requireAdmin();
  const materials = await listMaterials();
  return (
    <>
      <PageTitle title="Materials">
        <Link href="/admin/materials/new" className={buttonClass()}>
          Add material
        </Link>
      </PageTitle>
      {materials.length === 0 && <Card>There are no materials yet.</Card>}
      <ul className="space-y-3">
        {materials.map((material) => {
          const stock = [...material.sheets, ...material.tubes].filter(({ active }) => active);
          const unrated = stock.filter(({ hasRate }) => !hasRate).length;
          return (
            <li key={material.id}>
              <Link
                href={`/admin/materials/${material.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface px-6 py-4 hover:border-muted"
              >
                <span className="flex-1 font-medium">
                  {material.name} {material.grade}
                </span>
                <span className="text-sm text-muted">
                  {material.sheets.length} sheet, {material.tubes.length} tube
                </span>
                {unrated > 0 && <Badge>{unrated} without a rate</Badge>}
                {!material.active && <Badge>Hidden</Badge>}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
