import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Item, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { listServices } from "@/features/admin/catalog/store";
import { PageTitle } from "@/features/admin/fields";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Services" };

export default async function ServicesPage() {
  await requireAdmin();
  const services = await listServices();
  return (
    <>
      <PageTitle title="Services and finishes">
        <Button render={<Link href="/admin/services/new" />}>Add service</Button>
      </PageTitle>
      {services.length === 0 && (
        <Card>
          <CardContent>There are no services yet.</CardContent>
        </Card>
      )}
      <ItemGroup>
        {services.map((service) => (
          <li key={service.id}>
            <Item className="px-6" render={<Link href={`/admin/services/${service.id}`} />}>
              <ItemTitle>{service.name}</ItemTitle>
              <ItemDescription>{service.kind === "finish" ? "Finish" : "Service"}</ItemDescription>
              {service.active && !service.hasRate && <Badge variant="outline">No rate yet</Badge>}
              {!service.active && <Badge variant="outline">Hidden</Badge>}
            </Item>
          </li>
        ))}
      </ItemGroup>
    </>
  );
}
