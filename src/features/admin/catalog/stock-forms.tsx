"use client";

import { useState } from "react";
import { CheckboxField, SelectField, TextField } from "@/components/form-fields";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { TubeProfile } from "@/contracts/cad";
import { ActionForm } from "../action-form";
import { addSheet, addTube, editStock } from "./actions";

export function AddSheetForm({ materialId }: { materialId: string }) {
  return (
    <ActionForm
      action={addSheet.bind(null, materialId)}
      submitLabel="Add sheet"
      clearOnSuccess
      variant="outline"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Thickness (in)" name="thicknessIn" required inputMode="decimal" />
        <TextField
          label="Label"
          name="label"
          required
          maxLength={60}
          hint="Such as 1/4 in or 16 ga"
        />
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
      variant="outline"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          label="Shape"
          name="profile"
          value={profile}
          onChange={(event) => setProfile(event.target.value as TubeProfile)}
        >
          <NativeSelectOption value="square">Square</NativeSelectOption>
          <NativeSelectOption value="rect">Rectangular</NativeSelectOption>
          <NativeSelectOption value="round">Round</NativeSelectOption>
        </SelectField>
        <TextField
          label={profile === "round" ? "Outside diameter (in)" : "Outside width (in)"}
          name="widthIn"
          required
          inputMode="decimal"
        />
        {profile === "rect" ? (
          <TextField label="Outside height (in)" name="heightIn" required inputMode="decimal" />
        ) : (
          <input type="hidden" name="heightIn" value="" />
        )}
        <TextField label="Wall (in)" name="wallIn" required inputMode="decimal" />
        <TextField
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
        variant="outline"
        className="flex flex-wrap items-center gap-4"
      >
        <span className="w-44 text-sm text-muted-foreground tabular-nums">{size}</span>
        <Input
          name="label"
          aria-label={`Label for ${size}`}
          required
          maxLength={60}
          defaultValue={stock.label}
          className="w-auto min-w-48 flex-1"
        />
        <CheckboxField label="Show" name="active" defaultChecked={stock.active} />
        {!stock.hasRate && <Badge variant="outline">No rate yet</Badge>}
      </ActionForm>
    </li>
  );
}
