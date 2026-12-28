"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import type { TubeProfile } from "@/contracts/cad";
import { ActionForm } from "../action-form";
import { Badge, Checkbox, Select } from "../fields";
import { addSheet, addTube, editStock } from "./actions";

export function AddSheetForm({ materialId }: { materialId: string }) {
  return (
    <ActionForm
      action={addSheet.bind(null, materialId)}
      submitLabel="Add sheet"
      clearOnSuccess
      variant="secondary"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Thickness (in)" name="thicknessIn" required inputMode="decimal" />
        <Field label="Label" name="label" required maxLength={60} hint="Such as 1/4 in or 16 ga" />
      </div>
    </ActionForm>
  );
}

export function AddTubeForm({ materialId }: { materialId: string }) {
  const [profile, setProfile] = useState<TubeProfile>("square");
  return (
    <ActionForm
      action={addTube.bind(null, materialId)}
      submitLabel="Add tube"
      clearOnSuccess
      variant="secondary"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          label="Shape"
          name="profile"
          value={profile}
          onChange={(event) => setProfile(event.target.value as TubeProfile)}
        >
          <option value="square">Square</option>
          <option value="rect">Rectangular</option>
          <option value="round">Round</option>
        </Select>
        <Field
          label={profile === "round" ? "Outside diameter (in)" : "Outside width (in)"}
          name="widthIn"
          required
          inputMode="decimal"
        />
        {profile === "rect" ? (
          <Field label="Outside height (in)" name="heightIn" required inputMode="decimal" />
        ) : (
          <input type="hidden" name="heightIn" value="" />
        )}
        <Field label="Wall (in)" name="wallIn" required inputMode="decimal" />
        <Field
          label="Label"
          name="label"
          required
          maxLength={60}
          hint="Such as 2 × 2 in, 0.12 in wall"
        />
      </div>
    </ActionForm>
  );
}

export function StockRow({
  process,
  stock,
  size,
}: {
  process: "sheet" | "tube";
  stock: { id: string; label: string; active: boolean; hasRate: boolean };
  size: string;
}) {
  return (
    <li className="py-3">
      <ActionForm
        action={editStock.bind(null, process, stock.id)}
        submitLabel="Save"
        variant="secondary"
        className="flex flex-wrap items-center gap-4"
      >
        <span className="w-44 text-sm text-muted tabular-nums">{size}</span>
        <input
          name="label"
          aria-label={`Label for ${size}`}
          required
          maxLength={60}
          defaultValue={stock.label}
          className="h-11 flex-1 rounded-md border border-line bg-surface px-3"
        />
        <Checkbox label="Show" name="active" defaultChecked={stock.active} />
        {!stock.hasRate && <Badge>No rate yet</Badge>}
      </ActionForm>
    </li>
  );
}
