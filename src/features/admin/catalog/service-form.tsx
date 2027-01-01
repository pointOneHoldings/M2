"use client";

import { useState } from "react";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { services } from "@/db";
import { ActionForm } from "../action-form";
import { saveService } from "./actions";

type Service = typeof services.$inferSelect;
const PART_KINDS = [
  { value: "flat", label: "Flat parts" },
  { value: "bent", label: "Bent parts" },
  { value: "tube", label: "Tube" },
] as const;

export function ServiceForm({
  service,
  nextPosition = 0,
}: {
  service?: Service;
  nextPosition?: number;
}) {
  return (
    <ActionForm
      action={saveService.bind(null, service?.id ?? null)}
      submitLabel={service ? "Save service" : "Add service"}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Name" name="name" required maxLength={60} defaultValue={service?.name} />
        <SelectField label="Shown under" name="kind" defaultValue={service?.kind ?? "finish"}>
          <NativeSelectOption value="service">Services</NativeSelectOption>
          <NativeSelectOption value="finish">Finishes</NativeSelectOption>
        </SelectField>
      </div>
      <TextAreaField
        label="Description"
        name="description"
        maxLength={300}
        defaultValue={service?.description}
      />
      <FieldSet>
        <FieldLegend className="mb-2">Available for</FieldLegend>
        <div className="flex flex-wrap gap-5">
          {PART_KINDS.map(({ value, label }) => (
            <CheckboxField
              key={value}
              label={label}
              name="partKinds"
              value={value}
              defaultChecked={service?.partKinds.includes(value) ?? true}
            />
          ))}
        </div>
      </FieldSet>
      {/* Starts again once saved, so that new choices have the ids they were given. */}
      <Choices key={service?.options.map(({ id }) => id).join()} saved={service?.options ?? []} />
      <TextField
        label="Position in the list"
        name="sortOrder"
        required
        inputMode="numeric"
        className="w-24"
        defaultValue={String(service?.sortOrder ?? nextPosition)}
      />
      <CheckboxField
        label="Selected before the customer chooses"
        name="preselected"
        defaultChecked={service?.preselected}
      />
      <CheckboxField
        label="Show in the store"
        name="active"
        defaultChecked={service?.active ?? true}
      />
    </ActionForm>
  );
}

function Choices({ saved }: { saved: Service["options"] }) {
  const [options, setOptions] = useState(() =>
    saved.map((option) => ({ ...option, key: option.id })),
  );
  return (
    <FieldSet>
      <FieldLegend>Choices</FieldLegend>
      <FieldDescription className="mt-1">
        Such as colors. The customer has to pick one. Leave empty if there is nothing to choose.
      </FieldDescription>
      <ul className="mt-3 space-y-2">
        {options.map((option, index) => (
          <li key={option.key} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="optionId" value={option.id} />
            <Input
              name="optionName"
              aria-label={`Choice ${index + 1}: name`}
              placeholder="Matte black"
              required
              maxLength={60}
              defaultValue={option.name}
              className="w-auto flex-1"
            />
            <Input
              name="optionHex"
              aria-label={`Choice ${index + 1}: color code`}
              placeholder="#1c1c1c"
              defaultValue={option.hex}
              className="w-28"
            />
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Remove choice ${index + 1}`}
              onClick={() => setOptions(options.filter(({ key }) => key !== option.key))}
              className="text-muted-foreground hover:text-destructive"
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        className="mt-3"
        onClick={() => setOptions([...options, { id: "", name: "", key: crypto.randomUUID() }])}
      >
        Add choice
      </Button>
    </FieldSet>
  );
}
