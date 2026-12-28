"use client";

import { useState, useTransition } from "react";
import { ErrorText } from "@/components/ui";
import type { ActionResult } from "./action-result";
import { undoShipment } from "./admin-actions";

export function RemoveShipment({ orderId, shipmentId }: { orderId: string; shipmentId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ActionResult>(null);
  return (
    <>
      <button
        type="button"
        className="ml-2 text-accent underline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => setError(await undoShipment(orderId, shipmentId)))
        }
      >
        Wrong number, remove it
      </button>
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}
