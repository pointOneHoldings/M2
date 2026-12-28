"use client";

import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";
import { formatInches, formatSize, type ReadyPart } from "@/features/parts/part";

const PartScene = dynamic(() => import("./part-scene"), {
  ssr: false,
  loading: () => <Message>Loading the 3D view…</Message>,
});

/** The part in 3D or as a flat outline, with its size underneath. */
export function PartViewer({
  part,
  thicknessIn,
  color,
}: {
  part: ReadyPart;
  /** The chosen sheet's thickness, once there is one. */
  thicknessIn: number | null;
  color: string;
}) {
  const { analysis, glbUrl, svgUrl } = part;
  const views = [...(glbUrl ? ["3D" as const] : []), ...(svgUrl ? ["2D" as const] : [])];
  const [chosen, setView] = useState<"3D" | "2D">("3D");
  const view = views.includes(chosen) ? chosen : views[0];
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
          // eslint-disable-next-line @next/next/no-img-element -- a customer's SVG, kept out of the page
          <img src={svgUrl} alt={`Flat outline of ${part.name}`} className="size-full p-8" />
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
        {drawnFlat && <span className="w-full text-muted">Shown flat, before it&apos;s bent.</span>}
      </figcaption>
    </figure>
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
