"use client";

import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";
import type { PartAnalysis } from "@/contracts/cad";
import { fileNotes, formatInches, formatSize, type ReadyPart } from "@/features/parts/part";
import { UnitsControl } from "@/features/parts/units-control";

const PartScene = dynamic(() => import("./part-scene"), {
  ssr: false,
  loading: () => <Message>Loading the 3D view…</Message>,
});

/** The part in 3D or as a flat outline, with its size underneath. */
export function PartViewer({
  part,
  thicknessIn,
  color,
  numberBends = false,
  onRemeasured,
}: {
  part: ReadyPart;
  /** The chosen sheet's thickness, once there is one. */
  thicknessIn: number | null;
  color: string;
  /** Opens on the 2D view with each bend numbered, if the drawing says where they are. */
  numberBends?: boolean;
  /** Called after the customer corrects the units. */
  onRemeasured: () => void;
}) {
  const { analysis, glbUrl, svgUrl } = part;
  const views = [...(glbUrl ? ["3D" as const] : []), ...(svgUrl ? ["2D" as const] : [])];
  const [chosen, setView] = useState<"3D" | "2D">();
  const canNumber = numberBends && svgUrl !== null && hasBendLines(analysis);
  const view = views.find((name) => name === (chosen ?? (canNumber ? "2D" : "3D"))) ?? views[0];
  const nominal = analysis.previews.nominalThicknessIn;
  const thicknessScale = nominal && thicknessIn ? thicknessIn / nominal : 1;
  const drawnFlat = analysis.kind === "bent" && nominal !== null;

  return (
    <figure className="overflow-hidden rounded-lg border border-line bg-surface">
      <div className="relative h-72 bg-linear-to-b from-white to-background sm:h-96">
        {view === "3D" && glbUrl ? (
          <SceneBoundary
            key={glbUrl}
            fallback={
              <Message>
                The 3D view didn&apos;t load. Your part and its price aren&apos;t affected.
              </Message>
            }
          >
            <PartScene url={glbUrl} color={color} thicknessScale={thicknessScale} />
          </SceneBoundary>
        ) : view === "2D" && svgUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a customer's SVG, kept out of the page */}
            <img src={svgUrl} alt={`Flat outline of ${part.name}`} className="size-full p-8" />
            <BendNumbers analysis={analysis} />
          </>
        ) : (
          <Message>There&apos;s no picture for this part, but we have its measurements.</Message>
        )}
        {views.length > 1 && (
          <div role="group" aria-label="View" className="absolute top-3 right-3 flex text-sm">
            {views.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={view === name}
                onClick={() => setView(name)}
                className="border border-line bg-surface px-3 py-1.5 font-medium first:rounded-l-md last:-ml-px last:rounded-r-md aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white"
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-sm">
        <span className="font-medium">{formatSize(analysis, "in")}</span>
        <span className="text-muted">{formatSize(analysis, "mm")}</span>
        {thicknessIn !== null && nominal !== null && (
          <span className="text-muted">{formatInches(thicknessIn)} thick</span>
        )}
        <div className="w-full pt-1">
          <UnitsControl part={part} onChange={onRemeasured} />
        </div>
        {drawnFlat && <span className="w-full text-muted">Shown flat, before it&apos;s bent.</span>}
        {fileNotes(analysis).map((warning, index) => (
          <p key={index} className="w-full rounded-md bg-amber-50 p-2">
            {warning.message}
          </p>
        ))}
      </figcaption>
    </figure>
  );
}

const hasBendLines = (analysis: PartAnalysis) =>
  Boolean(analysis.previews.svgViewBox) && analysis.bends.some((bend) => bend.line);

/** Laid exactly over the outline, which scales the same way because the viewBox is the same. */
function BendNumbers({ analysis }: { analysis: PartAnalysis }) {
  const box = analysis.previews.svgViewBox;
  if (!box || !hasBendLines(analysis)) return null;
  const radius = Math.max(box[2], box[3]) * 0.035;
  return (
    <svg viewBox={box.join(" ")} className="absolute inset-0 size-full p-8" aria-hidden>
      {analysis.bends.map(({ line }, index) => {
        if (!line) return null;
        const [[x1, y1], [x2, y2]] = line;
        return (
          <g key={index} transform={`translate(${(x1 + x2) / 2} ${(y1 + y2) / 2})`}>
            <circle r={radius} className="fill-accent" />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={radius * 1.2}
              className="fill-white font-semibold"
            >
              {index + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Message({ children }: { children: ReactNode }) {
  return (
    <p className="flex size-full items-center justify-center px-8 text-center text-sm text-muted">
      {children}
    </p>
  );
}

/** Catches a preview that can't be loaded, and browsers without WebGL. */
class SceneBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
