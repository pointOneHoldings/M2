import { CheckboxField, TextAreaField, TextField } from "@/components/form-fields";
import type { materials } from "@/db";
import { ActionForm } from "../action-form";
import { show } from "../numbers";
import { saveMaterial } from "./actions";

export function MaterialForm({
  material,
  categories,
  nextPosition = 0,
}: {
  material?: typeof materials.$inferSelect;
  categories: string[];
  nextPosition?: number;
}) {
  return (
    <ActionForm
      action={saveMaterial.bind(null, material?.id ?? null)}
      submitLabel={material ? "Save material" : "Add material"}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Name" name="name" required maxLength={60} defaultValue={material?.name} />
        <TextField
          label="Grade"
          name="grade"
          required
          maxLength={60}
          defaultValue={material?.grade}
        />
        <TextField
          label="Category"
          name="category"
          required
          maxLength={60}
          list="categories"
          hint="The customer’s first choice, such as Steel"
          defaultValue={material?.category}
        />
        <datalist id="categories">
          {categories.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
        <TextField
          label="Density (lb per cubic inch)"
          name="densityLbPerCuIn"
          required
          inputMode="decimal"
          hint="Used for shipping weight. Steel is about 0.284"
          defaultValue={show(material?.densityLbPerCuIn ?? null)}
        />
      </div>
      <TextAreaField
        label="Description"
        name="description"
        maxLength={300}
        defaultValue={material?.description}
      />
      <TextField
        label="Position in the list"
        name="sortOrder"
        required
        inputMode="numeric"
        className="w-24"
        defaultValue={String(material?.sortOrder ?? nextPosition)}
      />
      <CheckboxField
        label="Show in the store"
        name="active"
        defaultChecked={material?.active ?? true}
      />
    </ActionForm>
  );
}
