import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";
import { listServices } from "@/features/admin/catalog/store";
import { Badge, PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Services" };

export default async function ServicesPage() {
  await requireAdmin();
  const services = await listServices();
  return (
    <>
      <PageTitle title="Services and finishes">
        <Link href="/admin/services/new" className={buttonClass()}>
          Add service
        </Link>
      </PageTitle>
      {services.length === 0 && <Card>There are no services yet.</Card>}
      <ul className="space-y-3">
        {services.map((service) => (
          <li key={service.id}>
            <Link
              href={`/admin/services/${service.id}`}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface px-6 py-4 hover:border-muted"
            >
              <span className="flex-1 font-medium">{service.name}</span>
              <span className="text-sm text-muted">
                {service.kind === "finish" ? "Finish" : "Service"}
              </span>
              {service.active && !service.hasRate && <Badge>No rate yet</Badge>}
              {!service.active && <Badge>Hidden</Badge>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
