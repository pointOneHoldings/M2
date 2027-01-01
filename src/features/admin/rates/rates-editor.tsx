"use client";

import { useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { CheckboxField, TextField } from "@/components/form-fields";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CellInput } from "../fields";
import { saveRates } from "./actions";
import type { DraftErrors, RateDraft } from "./draft";
import { SERVICE_FIELDS, SHEET_FIELDS, TUBE_FIELDS, type FieldSet } from "./fields";
import type { EditorData, EditorRow } from "./store";

type RowValue = { offered: boolean; values: Record<string, string> };
type Draft = Omit<RateDraft, "sheets" | "tubes" | "services"> &
  Record<"sheets" | "tubes" | "services", Record<string, RowValue>>;

const SETTINGS = [
  { name: "margin", label: "Margin", unit: "%", hint: "Share of the selling price you keep" },
  { name: "waste", label: "Waste allowance", unit: "%", hint: "Extra material billed per part" },
  { name: "minOrder", label: "Minimum order", unit: "$" },
  { name: "reviewOrder", label: "Review orders from", unit: "$", hint: "Blank reviews none" },
  { name: "productionDays", label: "Production days" },
  { name: "quoteValidDays", label: "Prices valid for", unit: "days", hint: "60 at most" },
] as const;

const SHIPPING = [
  { name: "base", label: "Base $" },
  { name: "perLb", label: "$ / lb" },
  { name: "minDays", label: "Fastest days" },
  { name: "maxDays", label: "Slowest days" },
  { name: "maxWeightLb", label: "Max lb" },
  { name: "maxLengthIn", label: "Max length, in" },
  { name: "maxLengthPlusGirthIn", label: "Max length + girth, in" },
] as const;

const EMPTY_SHIPPING: Draft["shipping"][number] = {
  name: "",
  carrier: "",
  base: "",
  perLb: "",
  minDays: "",
  maxDays: "",
  maxWeightLb: "",
  maxLengthIn: "",
  maxLengthPlusGirthIn: "",
};

/** What a discount does to the margin, once both are numbers. */
function marginLeft(margin: string, discount: string) {
  const left = 1 - (1 - Number(margin) / 100) / (1 - Number(discount) / 100);
  return discount.trim() && left >= 0 && left < 1
    ? `leaves a ${(left * 100).toFixed(1)}% margin`
    : "";
}

export function RatesEditor({
  data,
  activeCardId,
}: {
  data: EditorData;
  activeCardId: string | null;
}) {
  const [draft, setDraft] = useState<Draft>(data.draft as Draft);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [failure, setFailure] = useState<string>();
  const [pending, startTransition] = useTransition();
  const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrors({});
    setFailure(undefined);
    startTransition(async () => {
      const result = await saveRates(draft as RateDraft, activeCardId);
      startTransition(() => {
        if ("conflict" in result) {
          setFailure(
            "Someone else saved new rates while you were editing. Open this page in another tab to see theirs, then make your changes there.",
          );
        } else {
          setErrors(result.errors);
        }
      });
    });
  }

  const rowNames = new Map(
    [...data.sheets, ...data.tubes, ...data.services].map((row) => [row.id, row]),
  );
  const describe = (path: string) => {
    const row = rowNames.get(path.split(".")[1]);
    return row ? `${row.group}, ${row.label}: ` : "";
  };

  const table = (key: "sheets" | "tubes" | "services", title: string, fields: FieldSet) => (
    <RateTables
      title={title}
      section={key}
      rows={data[key]}
      fields={fields}
      values={draft[key]}
      errors={errors}
      onChange={(id, row) =>
        setDraft((current) => ({ ...current, [key]: { ...current[key], [id]: row } }))
      }
    />
  );

  const setItem = <K extends "discounts" | "shipping">(
    key: K,
    index: number,
    changes: Partial<Draft[K][number]>,
  ) =>
    setDraft((current) => ({
      ...current,
      [key]: current[key].map((item, i) => (i === index ? { ...item, ...changes } : item)),
    }));
  const removeItem = (key: "discounts" | "shipping", index: number) =>
    setDraft((current) => ({ ...current, [key]: current[key].filter((_, i) => i !== index) }));

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Margin and terms</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {SETTINGS.map(({ name, ...props }) => (
              <TextField
                key={name}
                inputMode="decimal"
                autoComplete="off"
                {...props}
                value={draft[name]}
                error={errors[name]}
                onChange={(event) => set({ [name]: event.target.value })}
              />
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quantity discounts</CardTitle>
          <CardDescription>
            Taken off the selling price, so they come out of your margin. The largest quantity
            reached applies.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {draft.discounts.map((item, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2 text-sm">
                <CellInput
                  aria-label={`Discount ${index + 1}: parts`}
                  value={item.minQuantity}
                  error={errors[`discounts.${index}.minQuantity`]}
                  onChange={(event) =>
                    setItem("discounts", index, { minQuantity: event.target.value })
                  }
                />
                parts or more:
                <CellInput
                  aria-label={`Discount ${index + 1}: percent off`}
                  value={item.discount}
                  error={errors[`discounts.${index}.discount`]}
                  onChange={(event) =>
                    setItem("discounts", index, { discount: event.target.value })
                  }
                />
                % off
                <span className="text-muted-foreground">
                  {marginLeft(draft.margin, item.discount)}
                </span>
                <RemoveButton
                  label={`Remove discount ${index + 1}`}
                  onClick={() => removeItem("discounts", index)}
                />
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() =>
              set({ discounts: [...draft.discounts, { minQuantity: "", discount: "" }] })
            }
          >
            Add discount
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quantities shown</CardTitle>
        </CardHeader>
        <CardContent>
          <TextField
            label="Show customers a price for"
            hint="Separate them with commas. Quantities that start a discount are added for you."
            value={draft.breaks}
            onChange={(event) => set({ breaks: event.target.value })}
          />
          {errors.breaks && <ErrorText>{errors.breaks}</ErrorText>}
        </CardContent>
      </Card>

      {table("sheets", "Sheet", SHEET_FIELDS)}
      {table("tubes", "Tube", TUBE_FIELDS)}
      {table("services", "Services and finishes", SERVICE_FIELDS)}

      <Card>
        <CardHeader>
          <CardTitle>Shipping</CardTitle>
          <CardDescription>Anything over a limit goes to a freight quote.</CardDescription>
        </CardHeader>
        <CardContent>
          <div>
            <Table className="w-auto">
              <TableHeader>
                <tr className="align-bottom">
                  {["Name", "Carrier", ...SHIPPING.map(({ label }) => label)].map((label) => (
                    <TableHead key={label}>{label}</TableHead>
                  ))}
                  <TableCell />
                </tr>
              </TableHeader>
              <TableBody>
                {draft.shipping.map((method, index) => (
                  <TableRow key={index} className="border-0">
                    {[{ name: "name" }, { name: "carrier" }, ...SHIPPING].map((column) => {
                      const name = column.name as keyof typeof method;
                      return (
                        <TableCell key={name}>
                          <CellInput
                            aria-label={`Shipping ${index + 1}: ${name}`}
                            className={name === "name" || name === "carrier" ? "w-28" : "w-17"}
                            inputMode={name === "name" || name === "carrier" ? "text" : "decimal"}
                            value={method[name]}
                            error={errors[`shipping.${index}.${name}`]}
                            onChange={(event) =>
                              setItem("shipping", index, { [name]: event.target.value })
                            }
                          />
                        </TableCell>
                      );
                    })}
                    <TableCell>
                      <RemoveButton
                        label={`Remove shipping ${index + 1}`}
                        onClick={() => removeItem("shipping", index)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => set({ shipping: [...draft.shipping, EMPTY_SHIPPING] })}
          >
            Add shipping method
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-5">
          <TextField
            label="What changed?"
            hint="For your own history, such as “New steel prices from MachineTop”"
            maxLength={200}
            value={draft.note}
            onChange={(event) => set({ note: event.target.value })}
          />
          <CheckboxField
            label="Some of these are still placeholder numbers. The live site shows no instant prices until you clear this."
            checked={draft.placeholder}
            onCheckedChange={(checked) => set({ placeholder: checked === true })}
          />
          {failure && <ErrorText>{failure}</ErrorText>}
          {Object.keys(errors).length > 0 && (
            <Alert variant="destructive">
              <AlertTitle>Nothing was saved. Fix these first:</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-5">
                  {Object.entries(errors).map(([path, message]) => (
                    <li key={path}>
                      {describe(path)}
                      {message}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save and use these rates"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Prices customers already have don’t change.
            </p>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      onClick={onClick}
      className="text-muted-foreground hover:text-destructive"
    >
      Remove
    </Button>
  );
}

/** One table per material, because every material has the same columns. */
function RateTables({
  title,
  section,
  rows,
  fields,
  values,
  errors,
  onChange,
}: {
  title: string;
  section: string;
  rows: EditorRow[];
  fields: FieldSet;
  values: Record<string, RowValue>;
  errors: DraftErrors;
  onChange: (id: string, row: RowValue) => void;
}) {
  const groups = Map.groupBy(rows, (row) => row.group);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing to price yet.</p>
        )}
        {[...groups].map(([group, groupRows]) => (
          <div key={group} className="not-first:mt-4">
            <Table className="w-auto">
              {group !== title && <TableCaption>{group}</TableCaption>}
              <TableHeader>
                <tr className="align-bottom">
                  <TableHead className="sticky left-0 z-10 bg-card pr-4">Offered</TableHead>
                  {Object.entries(fields).map(([name, { label, unit }]) => (
                    <TableHead key={name}>
                      {label}
                      <span className="block font-normal whitespace-nowrap text-muted-foreground">
                        {unit}
                      </span>
                    </TableHead>
                  ))}
                </tr>
              </TableHeader>
              <TableBody>
                {groupRows.map((row, index) => {
                  const value = values[row.id];
                  const above = index > 0 ? values[groupRows[index - 1].id] : undefined;
                  const blank = value.offered && Object.values(value.values).every((text) => !text);
                  return (
                    <TableRow key={row.id} className="border-0">
                      <TableHead
                        scope="row"
                        className="sticky left-0 z-10 bg-card pr-4 align-middle font-normal whitespace-nowrap"
                      >
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={value.offered}
                            onCheckedChange={(checked) =>
                              onChange(row.id, { ...value, offered: checked === true })
                            }
                          />
                          {row.label}
                        </label>
                      </TableHead>
                      {Object.entries(fields).map(([name, { label }]) => (
                        <TableCell key={name}>
                          <CellInput
                            aria-label={`${group}, ${row.label}: ${label}`}
                            disabled={!value.offered}
                            value={value.values[name]}
                            error={errors[`${section}.${row.id}.values.${name}`]}
                            onChange={(event) =>
                              onChange(row.id, {
                                ...value,
                                values: { ...value.values, [name]: event.target.value },
                              })
                            }
                          />
                        </TableCell>
                      ))}
                      {blank && above?.offered && (
                        <TableCell>
                          <Button
                            variant="link"
                            size="sm"
                            onClick={() => onChange(row.id, { ...value, values: above.values })}
                          >
                            Copy the row above
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
