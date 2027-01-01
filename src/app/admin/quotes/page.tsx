import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Item, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { PageTitle } from "@/features/admin/fields";
import { day } from "@/features/admin/numbers";
import {
  listRequests,
  REQUEST_TABS,
  STATUS_LABELS,
  type RequestTab,
} from "@/features/custom-quotes/store";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Custom quotes" };

export default async function CustomQuotesPage({ searchParams }: PageProps<"/admin/quotes">) {
  await requireAdmin();
  const { show } = await searchParams;
  const tab: RequestTab = show === "answered" || show === "declined" ? show : "open";
  const requests = await listRequests(tab);
  return (
    <>
      <PageTitle title="Custom quotes">
        <nav aria-label="Filter" className="flex gap-4 text-sm font-medium">
          {Object.entries(REQUEST_TABS).map(([key, { label }]) => (
            <Link
              key={key}
              href={key === "open" ? "/admin/quotes" : `/admin/quotes?show=${key}`}
              aria-current={key === tab ? "page" : undefined}
              className="text-muted-foreground hover:text-foreground aria-[current]:text-foreground aria-[current]:underline"
            >
              {label}
            </Link>
          ))}
        </nav>
      </PageTitle>
      {requests.length === 0 && (
        <Card>
          <CardContent>
            <p className="text-muted-foreground">
              {tab === "open" ? "Nothing is waiting for a price." : "Nothing here yet."}
            </p>
          </CardContent>
        </Card>
      )}
      <ItemGroup>
        {requests.map((request) => (
          <li key={request.id}>
            <Item className="px-6" render={<Link href={`/admin/quotes/${request.id}`} />}>
              <ItemTitle>{request.partName}</ItemTitle>
              <ItemDescription>Quantity {request.quantity}</ItemDescription>
              <ItemDescription>{request.contactName}</ItemDescription>
              <ItemDescription>{day(request.createdAt)}</ItemDescription>
              <Badge variant="outline">{STATUS_LABELS[request.status]}</Badge>
            </Item>
          </li>
        ))}
      </ItemGroup>
    </>
  );
}
