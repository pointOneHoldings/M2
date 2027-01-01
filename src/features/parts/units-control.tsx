"use client";

import { useState } from "react";
import { ErrorText } from "@/components/error-text";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
        <span aria-hidden className="text-muted-foreground">
          Drawn in
        </span>
        <ToggleGroup
          aria-label="Units the file was drawn in"
          value={units.used === "in" || units.used === "mm" ? units.used : null}
          onValueChange={change}
          disabled={busy}
        >
          <ToggleGroupItem value="in">inch</ToggleGroupItem>
          <ToggleGroupItem value="mm">mm</ToggleGroupItem>
        </ToggleGroup>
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
