import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { ServiceForm } from "@/features/admin/catalog/service-form";
import { listServices } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Service" };

export default async function ServicePage({ params }: PageProps<"/admin/services/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const service = (await listServices()).find((candidate) => candidate.id === id);
  if (!service) notFound();
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={service.name}>
        <Link
          href="/admin/rates"
          className="text-sm font-medium text-primary underline underline-offset-4"
        >
          Set rates
        </Link>
      </PageTitle>
      {!service.hasRate && (
        <Alert role="status">
          Customers won’t see this until it has a rate. Set one on the rates page.
        </Alert>
      )}
      <Card>
        <CardContent>
          <ServiceForm service={service} />
        </CardContent>
      </Card>
    </div>
  );
}
