"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";
import type { services } from "@/db";
import { ActionForm } from "../action-form";
import { Checkbox, Select, TextArea } from "../fields";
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
        <Field label="Name" name="name" required maxLength={60} defaultValue={service?.name} />
        <Select label="Shown under" name="kind" defaultValue={service?.kind ?? "finish"}>
          <option value="service">Services</option>
          <option value="finish">Finishes</option>
        </Select>
      </div>
      <TextArea
        label="Description"
        name="description"
        maxLength={300}
        defaultValue={service?.description}
      />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Available for</legend>
        <div className="flex flex-wrap gap-5">
          {PART_KINDS.map(({ value, label }) => (
            <Checkbox
              key={value}
              label={label}
              name="partKinds"
              value={value}
              defaultChecked={service?.partKinds.includes(value) ?? true}
            />
          ))}
        </div>
      </fieldset>
      {/* Starts again once saved, so that new choices have the ids they were given. */}
      <Choices key={service?.options.map(({ id }) => id).join()} saved={service?.options ?? []} />
      <Field
        label="Position in the list"
        name="sortOrder"
        required
        inputMode="numeric"
        className="mt-1.5 block h-11 w-24 rounded-md border border-line bg-surface px-3 text-base font-normal"
        defaultValue={service?.sortOrder ?? nextPosition}
      />
      <Checkbox
        label="Selected before the customer chooses"
        name="preselected"
        defaultChecked={service?.preselected}
      />
      <Checkbox label="Show in the store" name="active" defaultChecked={service?.active ?? true} />
    </ActionForm>
  );
}

function Choices({ saved }: { saved: Service["options"] }) {
  const [options, setOptions] = useState(() =>
    saved.map((option) => ({ ...option, key: option.id })),
  );
  return (
    <fieldset>
      <legend className="text-sm font-medium">Choices</legend>
      <p className="mt-1 text-sm text-muted">
        Such as colors. The customer has to pick one. Leave empty if there is nothing to choose.
      </p>
      <ul className="mt-3 space-y-2">
        {options.map((option, index) => (
          <li key={option.key} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="optionId" value={option.id} />
            <input
              name="optionName"
              aria-label={`Choice ${index + 1}: name`}
              placeholder="Matte black"
              required
              maxLength={60}
              defaultValue={option.name}
              className="h-11 flex-1 rounded-md border border-line bg-surface px-3"
            />
            <input
              name="optionHex"
              aria-label={`Choice ${index + 1}: color code`}
              placeholder="#1c1c1c"
              defaultValue={option.hex}
              className="h-11 w-28 rounded-md border border-line bg-surface px-3"
            />
            <button
              type="button"
              aria-label={`Remove choice ${index + 1}`}
              onClick={() => setOptions(options.filter(({ key }) => key !== option.key))}
              className="h-11 px-2 text-sm text-muted underline hover:text-danger"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        className="mt-3"
        onClick={() => setOptions([...options, { id: "", name: "", key: crypto.randomUUID() }])}
      >
        Add choice
      </Button>
    </fieldset>
  );
}
