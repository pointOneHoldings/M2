"use client";

import { Toggle, ToggleGroup as ToggleGroupPrimitive } from "@ui-sdk/react/toggle";
import { cva, type VariantProps } from "class-variance-authority";
import { createContext, useContext, type ComponentProps } from "react";
import { cn } from "@/lib/utils";

const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 text-sm aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
  {
    variants: {
      variant: {
        /** Joined in one row, like a switch between two views. */
        joined:
          "border border-input bg-card px-3 py-1.5 font-medium not-first:-ml-px first:rounded-l-md last:rounded-r-md focus-visible:z-10 data-pressed:z-1 data-pressed:border-primary data-pressed:bg-primary data-pressed:text-primary-foreground",
        pill: "rounded-full border border-input bg-card px-4 py-1.5 font-medium data-pressed:border-foreground data-pressed:bg-foreground data-pressed:text-background",
      },
    },
    defaultVariants: { variant: "joined" },
  },
);

const VariantContext = createContext<VariantProps<typeof toggleVariants>["variant"]>("joined");

/**
 * Switches what's shown, or starts work, such as measuring again. Arrow keys only move, and Enter
 * or Space picks. For a choice that's part of the order, use `RadioGroup`.
 */
function ToggleGroup<T extends string>({
  className,
  variant = "joined",
  value,
  onValueChange,
  ...props
}: Omit<
  ComponentProps<typeof ToggleGroupPrimitive>,
  "className" | "value" | "defaultValue" | "onValueChange" | "multiple"
> &
  VariantProps<typeof toggleVariants> & {
    className?: string;
    /** Null while none of the options is the current one. */
    value: T | null;
    onValueChange: (value: T) => void;
  }) {
  return (
    <VariantContext value={variant}>
      <ToggleGroupPrimitive
        className={cn("flex", variant !== "joined" && "flex-wrap gap-2", className)}
        value={value === null ? [] : [value]}
        onValueChange={([next]) => next !== undefined && onValueChange(next as T)}
        deselectable={false}
        {...props}
      />
    </VariantContext>
  );
}

function ToggleGroupItem({
  className,
  ...props
}: Omit<ComponentProps<typeof Toggle>, "className"> & { className?: string }) {
  return (
    <Toggle
      className={cn(toggleVariants({ variant: useContext(VariantContext) }), className)}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
