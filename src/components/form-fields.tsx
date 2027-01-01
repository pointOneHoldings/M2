/** A control with its label and hint, for the usual form. Build anything else from `ui/field`. */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";

type Labelled = { label: ReactNode; hint?: string };

export function TextField({
  label,
  hint,
  unit,
  error,
  ...props
}: ComponentProps<typeof Input> & Labelled & { unit?: string; error?: string }) {
  return (
    <Field invalid={error ? true : undefined}>
      <FieldLabel>
        {label}
        {unit && <span className="font-normal text-muted-foreground"> ({unit})</span>}
      </FieldLabel>
      <Input {...props} />
      {hint && !error && <FieldDescription>{hint}</FieldDescription>}
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}

export function TextAreaField({
  label,
  hint,
  ...props
}: ComponentProps<typeof Textarea> & Labelled) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Textarea rows={3} {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

export function SelectField({ label, hint, ...props }: ComponentProps<"select"> & Labelled) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <NativeSelect {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

export function CheckboxField({
  label,
  className,
  ...props
}: ComponentProps<typeof Checkbox> & { label: ReactNode }) {
  return (
    <Field orientation="horizontal" className={cn("w-fit", className)}>
      <Checkbox {...props} />
      <FieldLabel>{label}</FieldLabel>
    </Field>
  );
}
