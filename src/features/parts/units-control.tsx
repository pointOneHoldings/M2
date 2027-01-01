"use client";

import { useState } from "react";
import { ErrorText } from "@/components/ui";
import type { LengthUnit } from "@/contracts/cad";
import { messageOf, requestAnalysis } from "./client";
import type { PartView, ReadyPart } from "./part";

/** Lets the customer correct the units their file was drawn in, which measures it again. */
export function UnitsControl({
  part,
  onChange,
  onFailed,
}: {
  part: ReadyPart;
  onChange: (part: PartView) => void;
  onFailed?: () => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { units } = part.analysis;

  async function change(unit: LengthUnit) {
    if (unit === units.used) return;
    setBusy(true);
    setError(undefined);
    try {
      onChange(await requestAnalysis(part.id, unit));
    } catch (problem) {
      setError(messageOf(problem));
      onFailed?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span aria-hidden className="text-muted">
          Drawn in
        </span>
        <div role="group" aria-label="Units the file was drawn in" className="flex">
          {(["in", "mm"] as const).map((unit) => (
            <button
              key={unit}
              type="button"
              aria-pressed={units.used === unit}
              disabled={busy}
              onClick={() => change(unit)}
              className="border border-line bg-surface px-3 py-1 first:rounded-l-md last:-ml-px last:rounded-r-md disabled:opacity-60 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white"
            >
              {unit === "in" ? "inch" : "mm"}
            </button>
          ))}
        </div>
        {busy ? (
          <span role="status">Measuring again…</span>
        ) : units.source === "assumed" ? (
          <span className="font-medium">
            Your file didn&apos;t say its units. Is this the right size?
          </span>
        ) : (
          units.used !== "in" &&
          units.used !== "mm" && <span>Your file is drawn in {units.used}.</span>
        )}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
