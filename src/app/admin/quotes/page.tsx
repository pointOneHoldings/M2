import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { Badge, PageTitle } from "@/features/admin/fields";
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
              className="text-muted hover:text-foreground aria-[current]:text-foreground aria-[current]:underline"
            >
              {label}
            </Link>
          ))}
        </nav>
      </PageTitle>
      {requests.length === 0 && (
        <Card>
          <p className="text-muted">
            {tab === "open" ? "Nothing is waiting for a price." : "Nothing here yet."}
          </p>
        </Card>
      )}
      <ul className="space-y-3">
        {requests.map((request) => (
          <li key={request.id}>
            <Link
              href={`/admin/quotes/${request.id}`}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface px-6 py-4 hover:border-muted"
            >
              <span className="flex-1 font-medium">{request.partName}</span>
              <span className="text-sm text-muted">Quantity {request.quantity}</span>
              <span className="text-sm text-muted">{request.contactName}</span>
              <span className="text-sm text-muted">{day(request.createdAt)}</span>
              <Badge>{STATUS_LABELS[request.status]}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
