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
  const labels = placeLabels(analysis.bends, Math.max(box[2], box[3]) * 0.035);
  return (
    <svg viewBox={box.join(" ")} className="absolute inset-0 size-full p-8" aria-hidden>
      {labels.map(({ x, y, number, radius }) => (
        <g key={number} transform={`translate(${x} ${y})`}>
          <circle r={radius} className="fill-primary" />
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={radius * 1.2}
            className="fill-white font-semibold"
          >
            {number}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Numbers sit halfway along their bends, or step along them where they'd cover each other. */
export function placeLabels(bends: PartAnalysis["bends"], radius: number) {
  const drawn = bends.flatMap(({ line }, index) => (line ? [{ line, number: index + 1 }] : []));
  // All the same way round as the first, so that stepping along them moves the numbers apart.
  const direction = ([a, b]: (typeof drawn)[number]["line"]) => [b[0] - a[0], b[1] - a[1]];
  const lines = drawn.map(({ line, number }) => {
    const [[x, y], [firstX, firstY]] = [direction(line), direction(drawn[0].line)];
    const [a, b] = line;
    return { number, line: x * firstX + y * firstY < 0 ? [b, a] : [a, b] };
  });
  const place = (share: (index: number) => number) =>
    lines.map(({ line: [[x1, y1], [x2, y2]], number }, index) => ({
      number,
      x: x1 + (x2 - x1) * share(index),
      y: y1 + (y2 - y1) * share(index),
    }));
  const gap = (points: { x: number; y: number }[]) =>
    Math.min(
      ...points.flatMap((a, index) =>
        points.slice(index + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)),
      ),
    );
  const middle = place(() => 0.5);
  const stepped = place((index) => (index + 1) / (lines.length + 1));
  const best = gap(middle) >= radius * 2.2 || gap(middle) >= gap(stepped) ? middle : stepped;
  const fitted = Math.min(radius, gap(best) / 2.2);
  return best.map((point) => ({ ...point, radius: fitted }));
}
