"use client";

import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";
import { BendDrawing, hasBendLines } from "@/features/parts/bend-drawing";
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
  onUnitsFailed,
}: {
  part: ReadyPart;
  /** The chosen sheet's thickness, once there is one. */
  thicknessIn: number | null;
  color: string;
  /** Opens on the 2D view with each bend numbered, if the drawing says where they are. */
  numberBends?: boolean;
  /** Called after the customer corrects the units. */
  onRemeasured: () => void;
  /** Called when that didn't work, so the part is as it was. */
  onUnitsFailed: () => void;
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
    <Card render={<figure />} className="gap-0 overflow-hidden py-0">
      <div className="relative h-72 bg-linear-to-b from-card to-background sm:h-96">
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
          <BendDrawing url={svgUrl} name={part.name} analysis={analysis} />
        ) : (
          <Message>There&apos;s no picture for this part, but we have its measurements.</Message>
        )}
        {views.length > 1 && (
          <ToggleGroup
            aria-label="View"
            className="absolute top-3 right-3"
            value={view}
            onValueChange={setView}
          >
            {views.map((name) => (
              <ToggleGroupItem key={name} value={name}>
                {name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-3 text-sm">
        <span className="font-medium">{formatSize(analysis, "in")}</span>
        <span className="text-muted-foreground">{formatSize(analysis, "mm")}</span>
        {thicknessIn !== null && nominal !== null && (
          <span className="text-muted-foreground">{formatInches(thicknessIn)} thick</span>
        )}
        <div className="w-full pt-1">
          <UnitsControl part={part} onChange={onRemeasured} onFailed={onUnitsFailed} />
        </div>
        {drawnFlat && (
          <span className="w-full text-muted-foreground">Shown flat, before it&apos;s bent.</span>
        )}
        {fileNotes(analysis).map((warning, index) => (
          <Alert key={index} variant="warning" role="note" className="p-2">
            {warning.message}
          </Alert>
        ))}
      </figcaption>
    </Card>
  );
}

function Message({ children }: { children: ReactNode }) {
  return (
    <p className="flex size-full items-center justify-center px-8 text-center text-sm text-muted-foreground">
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
