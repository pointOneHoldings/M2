"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Item } from "@/components/ui/item";
import { fetchPart, messageOf, requestAnalysis } from "./client";
import { fileNotes, formatSize, kindName, type PartView } from "./part";
import { PartThumbnail } from "./part-thumbnail";
import { UnitsControl } from "./units-control";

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
  const pathname = usePathname();
  const href = `/parts/${part.id}`;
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

  async function tryAgain() {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await requestAnalysis(part.id));
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Item
      render={<article />}
      aria-label={part.name}
      aria-busy={analyzing}
      className="gap-x-5 gap-y-4 text-base"
    >
      <PartThumbnail part={part} />
      <div className="min-w-48 flex-1 space-y-1.5">
        <h3 className="font-medium break-words">{part.name}</h3>
        {analyzing ? (
          <p className="text-sm text-muted-foreground">Measuring your part…</p>
        ) : part.status === "ready" ? (
          <>
            <p className="text-sm text-muted-foreground">
              {kindName(part.analysis)} · {formatSize(part.analysis)}
            </p>
            {fileNotes(part.analysis).map((warning, index) => (
              <p key={index} className="text-sm">
                {warning.message}
              </p>
            ))}
            <UnitsControl part={part} onChange={onChange} />
          </>
        ) : (
          part.status === "failed" && <ErrorText>{part.error.message}</ErrorText>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        {children}
      </div>
      {part.status === "ready" && !analyzing && (
        <Button render={<Link href={href} />}>Continue</Button>
      )}
      {part.status === "failed" && part.error.retryable && !analyzing && (
        <Button variant="outline" onClick={tryAgain}>
          Try again
        </Button>
      )}
      {part.status === "failed" && !analyzing && pathname !== href && (
        <Button variant="outline" render={<Link href={href} />}>
          Get a quote
        </Button>
      )}
    </Item>
  );
}
