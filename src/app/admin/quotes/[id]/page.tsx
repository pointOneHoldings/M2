import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { TextAreaField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import { ActionForm } from "@/features/admin/action-form";
import { PageTitle } from "@/features/admin/fields";
import { day, money, show } from "@/features/admin/numbers";
import { saveRequestNote } from "@/features/custom-quotes/actions";
import { AnswerForm, DeclineForm, type AnswerDefaults } from "@/features/custom-quotes/answer-form";
import { getRequest, STATUS_LABELS, versionOf } from "@/features/custom-quotes/store";
import { estimatePrice, getActiveRateCard } from "@/features/pricing";
import { downloadUrl } from "@/server/files";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Custom quote" };

const UNITS = {
  in: "Inches",
  ft: "Feet",
  mm: "Millimeters",
  cm: "Centimeters",
  m: "Meters",
};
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

/** One line for each bend, with a gap to fill in where nobody gave the angle. */
function bendLines(analysis: PartAnalysis | null, configuration: PartConfiguration | null) {
  const chosen = configuration?.process === "sheet" ? configuration.bends : null;
  return (analysis?.bends ?? []).map((bend, index) => {
    const angle = bend.angleDeg ?? chosen?.[index]?.angleDeg;
    const direction = bend.direction ?? chosen?.[index]?.direction;
    return `Bend ${index + 1}: ${angle ? show(angle) : "___"}° ${direction ?? "___ (up or down)"}`;
  });
}

export default async function CustomQuotePage({ params }: PageProps<"/admin/quotes/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [found, card] = await Promise.all([getRequest(id), getActiveRateCard()]);
  if (!found) notFound();
  const { request, part, quote, chosen, sourceFile, drawing } = found;
  const analysis = part.status === "ready" ? part.analysis : null;
  const [fileUrl, drawingUrl] = await Promise.all([
    sourceFile && downloadUrl(sourceFile),
    drawing && downloadUrl(drawing),
  ]);

  const estimate =
    analysis && request.configuration
      ? await estimatePrice(analysis, request.configuration, request.quantity)
      : null;

  // The latest answer wins over the request, so sending a new price starts from the old one.
  const [length, width, height] = quote?.unitSizeIn ??
    estimate?.unitSizeIn ??
    analysis?.sizeIn ?? [null, null, null];
  const defaults: AnswerDefaults = {
    description:
      quote?.configuration.process === "custom"
        ? quote.configuration.description
        : [
            chosen?.material,
            ...bendLines(analysis, request.configuration),
            ...(chosen?.services ?? []),
          ]
            .filter(Boolean)
            .join("\n"),
    unitPrice: show(quote ? quote.unitPriceCents / 100 : null),
    quantity: show(quote?.quantity ?? request.quantity),
    shipping: show(quote && quote.shippingCents !== null ? quote.shippingCents / 100 : null),
    unitWeightLb: show(quote?.unitWeightLb ?? estimate?.unitWeightLb ?? null),
    length: show(length || null),
    width: show(width || null),
    height: show(height || null),
    productionDays: show(quote?.productionDays ?? card?.productionDays ?? null),
    validDays: show(card?.quoteValidDays ?? 30),
    reply: quote ? request.reply : "",
  };
  const target = {
    requestId: id,
    contactEmail: request.contactEmail,
    seen: versionOf(request, part),
  };

  return (
    <>
      <PageTitle title={part.name}>
        <Badge variant="outline">{STATUS_LABELS[request.status]}</Badge>
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Request</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm">
                {request.contactName},{" "}
                <a
                  href={`mailto:${request.contactEmail}`}
                  className="text-primary underline underline-offset-4"
                >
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
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Part</CardTitle>
            </CardHeader>
            <CardContent>
              {drawingUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- a signed link to an SVG
                <img
                  src={drawingUrl}
                  alt={`Drawing of ${part.name}`}
                  className="mb-4 max-h-72 w-full"
                />
              )}
              {part.error && <p className="text-sm">{part.error.message}</p>}
              {analysis && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
                  {measurements(analysis).map(([name, value]) => (
                    <div key={name} className="contents">
                      <dt className="text-muted-foreground">{name}</dt>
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
                <a
                  href={fileUrl}
                  className="mt-4 inline-block text-sm text-primary underline underline-offset-4"
                >
                  Download {sourceFile!.name}
                </a>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <ActionForm
                action={saveRequestNote.bind(null, id)}
                submitLabel="Save note"
                variant="outline"
              >
                <TextAreaField
                  label="Private note"
                  name="adminNote"
                  maxLength={5000}
                  defaultValue={request.adminNote}
                  hint="The customer never sees this. Saving one marks a new request as in review."
                />
              </ActionForm>
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          {request.status === "declined" && (
            <Card>
              <CardHeader>
                <CardTitle>Declined</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap">“{request.reply}”</p>
              </CardContent>
            </Card>
          )}
          {quote && (
            <Card>
              <CardHeader>
                <CardTitle>Price sent</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm">
                  {money(quote.unitPriceCents)} each for {quote.quantity}, {money(quote.totalCents)}{" "}
                  in total. Valid until {day(quote.expiresAt)}.
                </p>
                {request.reply && (
                  <p className="mt-2 text-sm whitespace-pre-wrap">“{request.reply}”</p>
                )}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{quote ? "Send a new price" : "Send a price"}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-5 text-sm">
                {estimate ? (
                  <>
                    {card?.placeholder && "Based on placeholder rates, so don’t rely on it. "}
                    Today’s rates for what they chose, ignoring limits: {money(
                      estimate.costCents,
                    )}{" "}
                    cost each at a quantity of {estimate.quantity}
                    {estimate.unitPriceCents !== null &&
                      `, which normally sells for ${money(estimate.unitPriceCents)}`}
                    .
                  </>
                ) : (
                  "There’s no suggested price. The part wasn’t fully measured, or your rates don’t cover what they chose."
                )}
              </p>
              {part.status === "ready" || part.status === "failed" ? (
                <AnswerForm {...target} defaults={defaults} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  This part is being measured. Reload the page in a minute.
                </p>
              )}
            </CardContent>
          </Card>
          {(request.status === "new" || request.status === "in_review") && (
            <Card>
              <CardHeader>
                <CardTitle>Or decline</CardTitle>
              </CardHeader>
              <CardContent>
                <DeclineForm {...target} />
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
