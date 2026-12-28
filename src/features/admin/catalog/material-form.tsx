import { Field } from "@/components/ui";
import type { materials } from "@/db";
import { ActionForm } from "../action-form";
import { Checkbox, TextArea } from "../fields";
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
        <Field label="Name" name="name" required maxLength={60} defaultValue={material?.name} />
        <Field label="Grade" name="grade" required maxLength={60} defaultValue={material?.grade} />
        <Field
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
        <Field
          label="Density (lb per cubic inch)"
          name="densityLbPerCuIn"
          required
          inputMode="decimal"
          hint="Used for shipping weight. Steel is about 0.284"
          defaultValue={show(material?.densityLbPerCuIn ?? null)}
        />
      </div>
      <TextArea
        label="Description"
        name="description"
        maxLength={300}
        defaultValue={material?.description}
      />
      <Field
        label="Position in the list"
        name="sortOrder"
        required
        inputMode="numeric"
        className="mt-1.5 block h-11 w-24 rounded-md border border-line bg-surface px-3 text-base font-normal"
        defaultValue={material?.sortOrder ?? nextPosition}
      />
      <Checkbox label="Show in the store" name="active" defaultChecked={material?.active ?? true} />
    </ActionForm>
  );
}
