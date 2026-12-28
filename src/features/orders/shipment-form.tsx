"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText, Field } from "@/components/ui";
import type { ActionResult } from "./action-result";
import { CARRIERS } from "./status";

/** For us and for the shop. */
export function ShipmentForm({
  another,
  submit,
}: {
  /** Something already shipped, so this adds a box. */
  another: boolean;
  submit: (shipment: { carrier: string; trackingNumber: string }) => Promise<ActionResult>;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ActionResult>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        startTransition(async () => {
          const result = await submit({
            carrier: String(data.get("carrier")),
            trackingNumber: String(data.get("trackingNumber")),
          });
          setError(result);
          if (result === null) form.reset();
        });
      }}
    >
      <label className="block text-sm font-medium">
        Carrier
        <select
          name="carrier"
          className="mt-1.5 block h-11 w-full rounded-md border border-line bg-surface px-3 text-base font-normal"
        >
          {CARRIERS.map((carrier) => (
            <option key={carrier}>{carrier}</option>
          ))}
        </select>
      </label>
      <Field label="Tracking number" name="trackingNumber" required maxLength={60} />
      <Button
        type="submit"
        className="w-full"
        variant={another ? "secondary" : "primary"}
        disabled={pending}
      >
        {another ? "Add another box" : "Mark as shipped"}
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
}
