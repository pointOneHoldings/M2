import {
  Radio,
  RadioGroup as RadioGroupPrimitive,
  RadioIndicator,
  type RadioGroupOptions,
} from "@ui-sdk/react/radio";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type ItemProps = Omit<ComponentProps<typeof Radio>, "className"> & { className?: string };

function RadioGroup<T extends string = string>({
  className,
  ...props
}: RadioGroupOptions<T> & {
  className?: string;
  children?: ReactNode;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return <RadioGroupPrimitive className={cn("grid gap-3", className)} {...props} />;
}

function RadioGroupItem({ className, ...props }: ItemProps) {
  return (
    // UI SDK puts a hidden native input beside each radio. `relative` keeps it there.
    <span className="relative inline-flex shrink-0">
      <Radio
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-full border border-muted-foreground bg-card data-checked:border-primary data-disabled:cursor-not-allowed",
          className,
        )}
        {...props}
      >
        <RadioIndicator className="size-2 rounded-full bg-primary" />
      </Radio>
    </span>
  );
}

/** A radio that looks like a button, for short options that sit side by side. */
function RadioGroupButton({ className, ...props }: ItemProps) {
  return (
    <span className="relative inline-flex max-w-full min-w-0">
      <Radio
        className={cn(
          "inline-flex min-w-0 items-center gap-2 rounded-md border border-input bg-card px-3 py-2 text-left text-sm font-medium wrap-anywhere hover:bg-accent data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:cursor-not-allowed data-disabled:bg-card data-disabled:text-muted-foreground data-disabled:line-through data-disabled:opacity-60",
          className,
        )}
        {...props}
      />
    </span>
  );
}

export { RadioGroup, RadioGroupButton, RadioGroupItem };
