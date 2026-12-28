import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import type { PartAnalysis } from "@/contracts/cad";
import { ActionForm } from "@/features/admin/action-form";
import { Badge, PageTitle, TextArea } from "@/features/admin/fields";
import { day, money, show } from "@/features/admin/numbers";
import { saveRequestNote } from "@/features/custom-quotes/actions";
import { AnswerForm, DeclineForm, type BendRow } from "@/features/custom-quotes/answer-form";
import { getRequest, listChoices, STATUS_LABELS } from "@/features/custom-quotes/store";
import { estimatePrice, getActiveRateCard } from "@/features/pricing";
import { downloadUrl } from "@/server/files";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Custom quote" };

const UNITS = { in: "Inches", mm: "Millimeters" };
const UNIT_SOURCES = {
  file: ", from the file",
  override: ", set by the customer",
  assumed: ", assumed: the file didn’t say",
};

function measurements(analysis: PartAnalysis): [string, string][] {
  const { tube, flatSizeIn, sizeIn } = analysis;
  const by = (values: readonly number[]) => `${values.map(show).join(" × ")} in`;
  const rows: [string, string | false][] = [
    ["Kind", analysis.kind],
    ["Size", by(sizeIn.filter((side) => side > 0))],
    ["Units", UNITS[analysis.units.used] + UNIT_SOURCES[analysis.units.source]],
    ["Flat size", flatSizeIn !== null && by(flatSizeIn)],
    ["Thickness", analysis.thicknessIn !== null && `${show(analysis.thicknessIn)} in`],
    [
      "Tube",
      tube !== null && `${tube.profile} ${by([tube.widthIn, tube.heightIn, tube.wallIn])} wall`,
    ],
    ["Cut length", analysis.cutLengthIn !== null && `${show(analysis.cutLengthIn)} in`],
    ["Cut starts", analysis.cutStarts !== null && String(analysis.cutStarts)],
    ["Bends", analysis.bends.length > 0 && String(analysis.bends.length)],
  ];
  return rows.filter((row): row is [string, string] => row[1] !== false);
}

export default async function CustomQuotePage({ params }: PageProps<"/admin/quotes/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [found, choices, card] = await Promise.all([
    getRequest(id),
    listChoices(),
    getActiveRateCard(),
  ]);
  if (!found) notFound();
  const { request, part, quote, chosen, sourceFile, drawing } = found;
  const { analysis } = part;
  const [fileUrl, drawingUrl] = await Promise.all([
    sourceFile && downloadUrl(sourceFile),
    drawing && downloadUrl(drawing),
  ]);

  // The latest answer wins over the request, so sending a new price starts from the old one.
  const configuration = quote?.configuration ?? request.configuration;
  const chosenBends = configuration?.process === "sheet" ? configuration.bends : null;
  const bends: BendRow[] = (analysis?.bends ?? []).map((bend, index) => ({
    label: `Bend ${index + 1}, ${show(bend.lengthIn)} in long`,
    angleDeg: chosenBends?.[index]?.angleDeg ?? bend.angleDeg,
    direction: chosenBends?.[index]?.direction ?? bend.direction,
  }));

  const estimate =
    analysis && configuration
      ? await estimatePrice(analysis, configuration, quote?.quantity ?? request.quantity)
      : null;

  return (
    <>
      <PageTitle title={part.name}>
        <Badge>{STATUS_LABELS[request.status]}</Badge>
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 text-lg font-semibold">Request</h2>
            <p className="text-sm">
              {request.contactName},{" "}
              <a href={`mailto:${request.contactEmail}`} className="text-accent underline">
                {request.contactEmail}
              </a>
              , {day(request.createdAt)}
            </p>
            <p className="mt-3 text-sm">
              Quantity {request.quantity}
              {chosen
                ? `, ${[chosen.material, ...chosen.services].join(", ")}`
                : ", no material chosen"}
            </p>
            {request.message && (
              <p className="mt-3 text-sm whitespace-pre-wrap">“{request.message}”</p>
            )}
            {request.reasons.length > 0 && (
              <>
                <h3 className="mt-5 text-sm font-semibold">Why it wasn’t priced instantly</h3>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {request.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 text-lg font-semibold">Part</h2>
            {drawingUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- a signed link to an SVG
              <img
                src={drawingUrl}
                alt={`Drawing of ${part.name}`}
                className="mb-4 max-h-72 w-full"
              />
            )}
            {analysis && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
                {measurements(analysis).map(([name, value]) => (
                  <div key={name} className="contents">
                    <dt className="text-muted">{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {analysis && analysis.warnings.length > 0 && (
              <ul className="mt-4 list-disc pl-5 text-sm">
                {analysis.warnings.map((warning, index) => (
                  <li key={index}>{warning.message}</li>
                ))}
              </ul>
            )}
            {fileUrl && (
              <a href={fileUrl} className="mt-4 inline-block text-sm text-accent underline">
                Download {sourceFile!.name}
              </a>
            )}
          </Card>
          <Card>
            <ActionForm
              action={saveRequestNote.bind(null, id)}
              submitLabel="Save note"
              variant="secondary"
            >
              <TextArea
                label="Private note"
                name="adminNote"
                maxLength={5000}
                defaultValue={request.adminNote}
                hint="The customer never sees this. Saving one marks a new request as in review."
              />
            </ActionForm>
          </Card>
        </div>
        <div className="space-y-6">
          {quote && (
            <Card>
              <h2 className="mb-2 text-lg font-semibold">Price sent</h2>
              <p className="text-sm">
                {money(quote.unitPriceCents)} each for {quote.quantity}, {money(quote.totalCents)}{" "}
                in total. Valid until {day(quote.expiresAt)}.
              </p>
            </Card>
          )}
          <Card>
            <h2 className="mb-4 text-lg font-semibold">
              {quote ? "Send a new price" : "Send a price"}
            </h2>
            {estimate && (
              <p className="mb-5 text-sm">
                At today’s rates, ignoring size limits, each part costs {money(estimate.costCents)}{" "}
                and would sell for {money(estimate.unitPriceCents)} at a quantity of{" "}
                {estimate.quantity}.
              </p>
            )}
            {part.status === "ready" && part.analyzedAt ? (
              <AnswerForm
                requestId={id}
                contactEmail={request.contactEmail}
                analyzedAt={part.analyzedAt.toISOString()}
                configuration={configuration}
                quantity={quote?.quantity ?? request.quantity}
                productionDays={quote?.productionDays ?? card?.productionDays ?? 5}
                validDays={card?.quoteValidDays ?? 30}
                bends={bends}
                choices={choices}
              />
            ) : (
              <p className="text-sm text-muted">
                This part is being measured again. Reload the page in a minute.
              </p>
            )}
          </Card>
          {(request.status === "new" || request.status === "in_review") && (
            <Card>
              <h2 className="mb-4 text-lg font-semibold">Or decline</h2>
              <DeclineForm requestId={id} contactEmail={request.contactEmail} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
