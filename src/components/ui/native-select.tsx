"use client";

import { useFieldControl } from "@ui-sdk/react/field";
import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The browser's own list, so phones show their picker and address autofill works. */
function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  const field = useFieldControl();
  const select = {
    ...props,
    name: props.name ?? field?.name,
    disabled: props.disabled || field?.disabled,
    "data-slot": "native-select",
    className: cn(
      "h-11 w-full appearance-none rounded-md border border-input bg-card pr-9 pl-3 text-base font-normal disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive",
      className,
    ),
  };
  return (
    <div className="relative" data-slot="native-select-wrapper">
      <select {...(field ? field.props(select) : select)} />
      <ChevronDownIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

function NativeSelectOption(props: ComponentProps<"option">) {
  return <option data-slot="native-select-option" {...props} />;
}

export { NativeSelect, NativeSelectOption };
