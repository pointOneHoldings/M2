import {
  Field as FieldPrimitive,
  FieldDescription as FieldDescriptionPrimitive,
  FieldError as FieldErrorPrimitive,
  FieldGroup as FieldGroupPrimitive,
  FieldLabel as FieldLabelPrimitive,
  FieldLegend as FieldLegendPrimitive,
  FieldSet as FieldSetPrimitive,
} from "@ui-sdk/react/field";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type Styled<T extends React.ElementType> = Omit<ComponentProps<T>, "className"> & {
  className?: string;
};

/** Ties a control to its label and description, which find each other through it. */
function Field({
  className,
  orientation = "vertical",
  ...props
}: Styled<typeof FieldPrimitive> & { orientation?: "vertical" | "horizontal" }) {
  return (
    <FieldPrimitive
      data-orientation={orientation}
      className={cn(
        "flex",
        orientation === "vertical" ? "flex-col gap-1.5" : "relative flex-row items-center gap-2",
        className,
      )}
      {...props}
    />
  );
}

function FieldLabel({ className, ...props }: Styled<typeof FieldLabelPrimitive>) {
  return <FieldLabelPrimitive className={cn("text-sm font-medium", className)} {...props} />;
}

function FieldDescription({ className, ...props }: Styled<typeof FieldDescriptionPrimitive>) {
  return (
    <FieldDescriptionPrimitive
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

/** What's wrong with the value. Pass `match` to show it whatever the browser thinks. */
function FieldError({ className, ...props }: Styled<typeof FieldErrorPrimitive>) {
  return (
    <FieldErrorPrimitive
      role="alert"
      className={cn("text-sm text-destructive", className)}
      {...props}
    />
  );
}

function FieldGroup({ className, ...props }: Styled<typeof FieldGroupPrimitive>) {
  return <FieldGroupPrimitive className={cn("flex flex-col gap-5", className)} {...props} />;
}

function FieldSet({ className, ...props }: Styled<typeof FieldSetPrimitive>) {
  return <FieldSetPrimitive className={cn("min-w-0", className)} {...props} />;
}

function FieldLegend({ className, ...props }: Styled<typeof FieldLegendPrimitive>) {
  return <FieldLegendPrimitive className={cn("text-sm font-medium", className)} {...props} />;
}

export { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet };
