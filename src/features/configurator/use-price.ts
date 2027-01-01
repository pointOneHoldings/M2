"use client";

import { useEffect, useState } from "react";
import type { PartConfiguration } from "@/contracts/configuration";
import type { PriceResult } from "@/contracts/pricing";
import { messageOf, postJson } from "@/features/parts/client";
import type { ReadyPart } from "@/features/parts/part";

/** Waits this long after a change, so typing a quantity asks for one price, not three. */
const SETTLE_MS = 200;

type Answer = { key: string } & ({ result: PriceResult } | { error: string });

/**
 * Keeps the price in step with the choices. `price` is the last one received, and `current`
 * says whether it matches the choices on screen. A null input has no price.
 */
export function usePrice(
  part: Pick<ReadyPart, "id" | "measuredAt">,
  input: { configuration: PartConfiguration; quantity: number } | null,
) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { id: partId, measuredAt } = part;
  const key = input && JSON.stringify({ ...input, measuredAt });

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const result = await postJson<PriceResult>(
          `/api/parts/${partId}/price`,
          JSON.parse(key),
          signal,
        );
        if (!signal.aborted) setAnswer({ key, result });
      } catch (error) {
        if (!signal.aborted) setAnswer({ key, error: messageOf(error) });
      }
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, partId, attempt]);

  const current = answer !== null && answer.key === key;
  return {
    price: key && answer && "result" in answer ? answer.result : null,
    error: current && "error" in answer ? answer.error : null,
    current,
    /** No usable input, such as an empty quantity. */
    idle: key === null,
    retry: () => {
      setAnswer(null);
      setAttempt((count) => count + 1);
    },
  };
}
