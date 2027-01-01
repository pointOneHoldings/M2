"use client";

import { useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { NativeSelectOption } from "@/components/ui/native-select";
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
      <SelectField label="Carrier" name="carrier">
        {CARRIERS.map((carrier) => (
          <NativeSelectOption key={carrier}>{carrier}</NativeSelectOption>
        ))}
      </SelectField>
      <TextField label="Tracking number" name="trackingNumber" required maxLength={60} />
      <Button
        type="submit"
        className="w-full"
        variant={another ? "outline" : "default"}
        disabled={pending}
      >
        {another ? "Add another box" : "Mark as shipped"}
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
}
