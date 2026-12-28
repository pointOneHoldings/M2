import type { PartAnalysis } from "@/contracts/cad";

export const hasBendLines = (analysis: PartAnalysis) =>
  Boolean(analysis.previews.svgViewBox) && analysis.bends.some((bend) => bend.line);

/** The flat outline, filling its container, with each bend numbered if we know where it is. */
export function BendDrawing({
  url,
  name,
  analysis,
}: {
  url: string;
  name: string;
  analysis: PartAnalysis;
}) {
  return (
    <div className="relative size-full p-8">
      {/* eslint-disable-next-line @next/next/no-img-element -- a customer's SVG, kept out of the page */}
      <img src={url} alt={`Flat outline of ${name}`} className="size-full" />
      <BendNumbers analysis={analysis} />
    </div>
  );
}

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
