/** What the shop opens from its email. No account, no prices and no store navigation needed. */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getCancelledJob, getJob, type Job } from "@/features/orders/jobs";
import { AddressLines, Shipments } from "@/features/orders/order-parts";
import { ShipmentForm } from "@/features/orders/shipment-form";
import { shipJob } from "@/features/orders/shop-actions";
import { shippingName } from "@/features/orders/status";
import { BendDrawing } from "@/features/parts/bend-drawing";
import { formatDate, formatSize } from "@/lib/format";
import { storage } from "@/server/storage";

export const metadata: Metadata = {
  title: "Job sheet",
  robots: { index: false },
  // The address is the password, so don't pass it on to other sites.
  referrer: "no-referrer",
};

const UNITS = { in: "inches", ft: "feet", mm: "millimeters", cm: "centimeters", m: "meters" };

export default async function JobPage({ params }: PageProps<"/jobs/[token]">) {
  const { token } = await params;
  const job = await getJob(token);
  if (!job) {
    const cancelled = await getCancelledJob(token);
    if (!cancelled) notFound();
    return (
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Job {cancelled.number} was cancelled
        </h1>
        <p className="mt-1">Please stop work on it, and don’t ship anything more.</p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Job {job.number}</h1>
          {job.estimatedShipDate && (
            <p className="mt-1">Ship by {formatDate(job.estimatedShipDate)}</p>
          )}
          <p className="mt-1 text-muted-foreground">
            Ship in plain packaging, with no prices or invoice in the box.
          </p>
        </div>
        <div>
          <h2 className="mb-1 text-sm font-medium">
            Ship to
            {job.shipping.maxDays !== null && `, by ${shippingName(job.shipping)}`}
          </h2>
          <AddressLines address={job.shippingAddress} />
        </div>
      </header>
      {job.items.map((item, index) => (
        <JobItem
          key={item.id}
          item={item}
          number={index + 1}
          fileUrl={`/jobs/${token}/files/${item.id}`}
        />
      ))}
      {(job.status === "in_production" || job.status === "shipped") && (
        <Card className="max-w-sm">
          <CardHeader>
            <CardTitle>Tracking</CardTitle>
          </CardHeader>
          <CardContent>
            {job.shipments.length > 0 && (
              <div className="mb-4">
                <Shipments shipments={job.shipments} />
              </div>
            )}
            <ShipmentForm another={job.shipments.length > 0} submit={shipJob.bind(null, token)} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** The shop needs the rest of the sheet even when a drawing can't be fetched. */
async function drawingLink(key: string) {
  try {
    return await storage().signDownload({ key });
  } catch (error) {
    console.error("Could not link to a drawing", key, error);
    return null;
  }
}

async function JobItem({
  item,
  number,
  fileUrl,
}: {
  item: Job["items"][number];
  number: number;
  fileUrl: string;
}) {
  const { analysis, configuration, drawingKey } = item;
  const isBent = analysis !== null && analysis.bends.length > 0;
  const drawingUrl = isBent && drawingKey ? await drawingLink(drawingKey) : null;
  const chosenBends = configuration.process === "sheet" ? configuration.bends : null;
  const facts = [
    ["Quantity", item.quantity.toLocaleString("en-US")],
    ["Make from", item.description],
    [
      "Finished size",
      analysis
        ? `${formatSize(analysis.sizeIn)} (file read in ${UNITS[analysis.units.used]})`
        : "See the file. We couldn't measure it.",
    ],
    ...(analysis?.flatSizeIn ? [["Flat size", formatSize(analysis.flatSizeIn)]] : []),
    ...(item.shippingAgreed
      ? [["Shipping", "Agreed for this part. Ask us before you ship it."]]
      : []),
  ];
  return (
    <Card>
      <CardContent>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold wrap-anywhere">
            {number}. {item.partName}
          </h2>
          <a
            href={fileUrl}
            className="text-sm wrap-anywhere text-primary underline underline-offset-4"
          >
            Download {item.fileName}
          </a>
        </div>
        <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="wrap-anywhere whitespace-pre-line">{value}</dd>
            </div>
          ))}
        </dl>
        {drawingUrl && (
          <div className="mt-4 h-72 max-w-xl rounded-md border print:break-inside-avoid">
            <BendDrawing url={drawingUrl} name={item.partName} analysis={analysis!} />
          </div>
        )}
        {isBent && (
          <Table className="tabular-nums">
            <TableCaption>Bends, measured from flat</TableCaption>
            <TableHeader className="text-muted-foreground">
              <tr>
                {["Bend", "Angle", "Direction", "Inside radius", "Length"].map((heading) => (
                  <TableHead key={heading} className="font-normal">
                    {heading}
                  </TableHead>
                ))}
              </tr>
            </TableHeader>
            <TableBody>
              {analysis.bends.map((bend, index) => {
                const angle = chosenBends?.[index]?.angleDeg ?? bend.angleDeg;
                return (
                  <TableRow key={index}>
                    <TableCell>{index + 1}</TableCell>
                    <TableCell>{angle === null ? "See file" : `${angle}°`}</TableCell>
                    <TableCell>
                      {chosenBends?.[index]?.direction ?? bend.direction ?? "See file"}
                    </TableCell>
                    <TableCell>
                      {bend.insideRadiusIn === null
                        ? "Your standard"
                        : `${Number(bend.insideRadiusIn.toFixed(3))} in`}
                    </TableCell>
                    <TableCell>{Number(bend.lengthIn.toFixed(3))} in</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
