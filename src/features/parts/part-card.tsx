"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, buttonClass, ErrorText } from "@/components/ui";
import type { LengthUnit } from "@/contracts/cad";
import { fetchPart, messageOf, requestAnalysis } from "./client";
import { blockingWarnings, formatSize, kindName, needsCustomQuote, type PartView } from "./part";
import { PartThumbnail } from "./part-thumbnail";

const POLL_MS = 2000;

/** One uploaded part: its size, a units switch, and the way on to the configurator. */
export function PartCard({
  part,
  onChange,
  children,
}: {
  part: PartView;
  onChange: (part: PartView) => void;
  /** Extra controls, shown under the size. */
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const analyzing = busy || part.status === "analyzing";

  // Another tab or an earlier visit may have started the analysis.
  useEffect(() => {
    if (part.status !== "analyzing" || busy) return;
    const timer = setInterval(() => {
      fetchPart(part.id).then(
        (latest) => latest.status !== "analyzing" && onChange(latest),
        () => {}, // Try again at the next tick.
      );
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [part, busy, onChange]);

  async function analyze(units?: LengthUnit) {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await requestAnalysis(part.id, units));
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      aria-label={part.name}
      aria-busy={analyzing}
      className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-lg border border-line bg-surface p-4"
    >
      <PartThumbnail part={part} />
      <div className="min-w-48 flex-1 space-y-1.5">
        <h3 className="font-medium break-words">{part.name}</h3>
        {analyzing ? (
          <p className="text-sm text-muted">Measuring your part…</p>
        ) : part.status === "ready" ? (
          <>
            <p className="text-sm text-muted">
              {kindName(part.analysis)} · {formatSize(part.analysis, part.analysis.units.used)}
            </p>
            {blockingWarnings(part.analysis)
              .slice(0, 1)
              .map((warning) => (
                <p key={warning.code} className="text-sm">
                  {warning.message}
                </p>
              ))}
            <UnitSwitch units={part.analysis.units} onChange={analyze} />
          </>
        ) : (
          part.status === "failed" && <ErrorText>{part.error.message}</ErrorText>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        {children}
      </div>
      {part.status === "ready" && !analyzing && (
        <Link href={`/parts/${part.id}`} className={buttonClass()}>
          {needsCustomQuote(part.analysis) ? "Get a quote" : "Configure"}
        </Link>
      )}
      {part.status === "failed" && part.error.retryable && !analyzing && (
        <Button variant="secondary" onClick={() => analyze()}>
          Try again
        </Button>
      )}
    </article>
  );
}

function UnitSwitch({
  units,
  onChange,
}: {
  units: { used: LengthUnit; source: "file" | "override" | "assumed" };
  onChange: (units: LengthUnit) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <div role="group" aria-label="Units the file was drawn in" className="flex">
        {(["in", "mm"] as const).map((unit) => (
          <button
            key={unit}
            type="button"
            aria-pressed={units.used === unit}
            onClick={() => units.used !== unit && onChange(unit)}
            className="border border-line px-3 py-1 first:rounded-l-md last:-ml-px last:rounded-r-md aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white"
          >
            {unit === "in" ? "inch" : "mm"}
          </button>
        ))}
      </div>
      {units.source === "assumed" && (
        <span className="font-medium">
          Your file didn&apos;t say its units. Is this the right size?
        </span>
      )}
    </div>
  );
}
