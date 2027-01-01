import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { ServiceForm } from "@/features/admin/catalog/service-form";
import { listServices } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Add service" };

export default async function NewServicePage() {
  await requireAdmin();
  const services = await listServices();
  return (
    <>
      <PageTitle title="Add service or finish" />
      <Card className="max-w-3xl">
        <CardContent>
          <ServiceForm
            nextPosition={Math.max(-1, ...services.map(({ sortOrder }) => sortOrder)) + 1}
          />
        </CardContent>
      </Card>
    </>
  );
}
