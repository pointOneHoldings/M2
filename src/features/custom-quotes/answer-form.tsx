"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import { ActionForm } from "@/features/admin/action-form";
import { TextArea } from "@/features/admin/fields";
import { money } from "@/features/admin/numbers";
import { sendAnswer, sendDecline } from "./actions";

/** The text each box starts with. */
export type AnswerDefaults = {
  description: string;
  unitPrice: string;
  quantity: string;
  shipping: string;
  unitWeightLb: string;
  length: string;
  width: string;
  height: string;
  productionDays: string;
  validDays: string;
  reply: string;
};

type Target = { requestId: string; contactEmail: string; seen: string };

export function AnswerForm({
  requestId,
  contactEmail,
  seen,
  defaults,
}: Target & { defaults: AnswerDefaults }) {
  // Belongs to what the boxes hold, so it doesn't follow the page when something else refreshes it.
  const [answering, setAnswering] = useState(seen);

  async function send(form: FormData) {
    const result = await sendAnswer(requestId, form);
    if (result.seen) setAnswering(result.seen);
    return result;
  }

  function confirm(form: FormData) {
    const number = (name: string) => Number(String(form.get(name)).replace(/[$,\s]/g, ""));
    const count = number("quantity");
    const cents = Math.round(number("unitPrice") * 100);
    return Number.isFinite(count * cents)
      ? `Email ${contactEmail} a price of ${money(cents)} each, ${money(cents * count)} for ${count}?`
      : `Email this price to ${contactEmail}?`;
  }
  const number = (name: keyof AnswerDefaults, label: string, hint?: string) => (
    <Field
      label={label}
      name={name}
      required
      inputMode="decimal"
      autoComplete="off"
      hint={hint}
      defaultValue={defaults[name]}
    />
  );

  return (
    <ActionForm action={send} submitLabel="Send price" confirm={confirm}>
      <input type="hidden" name="seen" value={answering} />
      <TextArea
        label="What the price includes"
        name="description"
        required
        rows={5}
        maxLength={1000}
        defaultValue={defaults.description}
        hint="Material, thickness, bends and finish. The customer sees this, and it goes on the order."
      />
      <div className="grid gap-5 sm:grid-cols-2">
        {number("unitPrice", "Price for one part ($)", "What the customer pays, with your margin")}
        {number("quantity", "Quantity")}
        {number("productionDays", "Production days")}
        {number("validDays", "Price valid for (days)")}
      </div>
      <fieldset className="space-y-5 border-t border-line pt-5">
        <legend className="sr-only">Shipping</legend>
        <Field
          label="Shipping for all of them ($)"
          name="shipping"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={defaults.shipping}
          hint="Fill this in for freight. Leave it blank to use your normal shipping rates."
        />
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {number("unitWeightLb", "Weight (lb)")}
          {number("length", "Length (in)")}
          {number("width", "Width (in)")}
          {number("height", "Height (in)")}
        </div>
        <p className="text-sm text-muted">Weight and size are for one part, before packing.</p>
      </fieldset>
      <TextArea
        label="Message to the customer"
        name="reply"
        maxLength={2000}
        defaultValue={defaults.reply}
        hint="Optional. It goes in the email and on their quote page."
      />
    </ActionForm>
  );
}

export function DeclineForm({ requestId, contactEmail, seen }: Target) {
  // The reason being typed is about the part as it was when the page opened.
  const [declining] = useState(seen);
  return (
    <ActionForm
      action={sendDecline.bind(null, requestId)}
      submitLabel="Decline"
      variant="secondary"
      confirm={() => `Email ${contactEmail} that you can't quote this part?`}
    >
      <input type="hidden" name="seen" value={declining} />
      <TextArea
        label="Why you can’t quote it"
        name="reply"
        required
        maxLength={2000}
        hint="The customer gets this in an email and on their quote page."
      />
    </ActionForm>
  );
}
