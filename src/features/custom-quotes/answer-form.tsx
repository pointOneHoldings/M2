"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import type { PartConfiguration } from "@/contracts/configuration";
import { ActionForm } from "@/features/admin/action-form";
import { Checkbox, Select, TextArea } from "@/features/admin/fields";
import { money } from "@/features/admin/numbers";
import { sendAnswer, sendDecline } from "./actions";
import type { Choices } from "./store";

export type BendRow = { label: string; angleDeg: number | null; direction: "up" | "down" | null };

export function AnswerForm({
  requestId,
  contactEmail,
  analyzedAt,
  configuration,
  quantity,
  productionDays,
  validDays,
  bends,
  choices,
}: {
  requestId: string;
  contactEmail: string;
  analyzedAt: string;
  configuration: PartConfiguration | null;
  quantity: number;
  productionDays: number;
  validDays: number;
  bends: BendRow[];
  choices: Choices;
}) {
  const chosenStock =
    configuration &&
    (configuration.process === "sheet"
      ? `sheet:${configuration.sheetStockId}`
      : `tube:${configuration.tubeStockId}`);
  const [stock, setStock] = useState(
    choices.stock.some(({ value }) => value === chosenStock) ? chosenStock! : "",
  );
  const groups = Map.groupBy(choices.stock, ({ group }) => group);

  function confirm(form: FormData) {
    const count = Number(String(form.get("quantity")).replaceAll(",", ""));
    const cents = Math.round(Number(String(form.get("unitPrice")).replace(/[$,\s]/g, "")) * 100);
    return Number.isFinite(count * cents)
      ? `Email ${contactEmail} a price of ${money(cents)} each, ${money(cents * count)} for ${count}?`
      : `Email this price to ${contactEmail}?`;
  }

  return (
    <ActionForm
      action={sendAnswer.bind(null, requestId)}
      submitLabel="Send price"
      confirm={confirm}
    >
      <input type="hidden" name="analyzedAt" value={analyzedAt} />
      <Select
        label="Material"
        name="stock"
        required
        value={stock}
        onChange={(event) => setStock(event.target.value)}
      >
        <option value="">Choose…</option>
        {[...groups].map(([group, rows]) => (
          <optgroup key={group} label={group}>
            {rows.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      {bends.length > 0 && stock.startsWith("sheet:") && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Bends</legend>
          <ul className="space-y-2 text-sm">
            {bends.map((bend, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2">
                <span className="w-44 text-muted">{bend.label}</span>
                <input
                  name="bendAngle"
                  type="number"
                  step="any"
                  min={0.1}
                  max={180}
                  required
                  aria-label={`${bend.label}: degrees`}
                  defaultValue={bend.angleDeg ?? ""}
                  className="h-11 w-24 rounded-md border border-line bg-surface px-3"
                />
                degrees
                <select
                  name="bendDirection"
                  required
                  aria-label={`${bend.label}: direction`}
                  defaultValue={bend.direction ?? ""}
                  className="h-11 rounded-md border border-line bg-surface px-3"
                >
                  <option value="">Choose…</option>
                  <option value="up">Up</option>
                  <option value="down">Down</option>
                </select>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      {choices.services.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Included in the price</legend>
          <ul className="space-y-2">
            {choices.services.map((service) => {
              const selected = configuration?.services.find(
                ({ serviceId }) => serviceId === service.id,
              );
              return (
                <li key={service.id} className="flex min-h-11 flex-wrap items-center gap-3">
                  <Checkbox
                    label={service.name}
                    name="service"
                    value={service.id}
                    defaultChecked={Boolean(selected)}
                  />
                  {service.options.length > 0 && (
                    <select
                      name={`option:${service.id}`}
                      aria-label={`${service.name}: choice`}
                      defaultValue={selected?.optionId ?? ""}
                      className="h-11 rounded-md border border-line bg-surface px-3 text-sm"
                    >
                      <option value="">Choose…</option>
                      {service.options.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Price for one part ($)"
          name="unitPrice"
          required
          inputMode="decimal"
          autoComplete="off"
          hint="What the customer pays, with your margin in it"
        />
        <Field
          label="Quantity"
          name="quantity"
          required
          inputMode="numeric"
          defaultValue={quantity}
        />
        <Field
          label="Production days"
          name="productionDays"
          required
          inputMode="numeric"
          defaultValue={productionDays}
        />
        <Field
          label="Price valid for (days)"
          name="validDays"
          required
          inputMode="numeric"
          defaultValue={validDays}
        />
      </div>
      <TextArea
        label="Message to the customer"
        name="message"
        maxLength={2000}
        hint="Optional. It goes in the email."
      />
    </ActionForm>
  );
}

export function DeclineForm({
  requestId,
  contactEmail,
}: {
  requestId: string;
  contactEmail: string;
}) {
  return (
    <ActionForm
      action={sendDecline.bind(null, requestId)}
      submitLabel="Decline"
      variant="secondary"
      confirm={() => `Email ${contactEmail} that you can't make this part?`}
    >
      <TextArea
        label="Why you can’t make it"
        name="message"
        required
        maxLength={2000}
        hint="The customer gets this in an email."
      />
    </ActionForm>
  );
}
