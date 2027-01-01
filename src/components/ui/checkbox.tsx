import { Checkbox as CheckboxPrimitive, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { CheckIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

function Checkbox({
  className,
  ...props
}: Omit<ComponentProps<typeof CheckboxPrimitive>, "className"> & { className?: string }) {
  return (
    // UI SDK puts a hidden native input beside the checkbox. The span keeps it there.
    <span className="relative inline-flex shrink-0">
      <CheckboxPrimitive
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-sm border border-muted-foreground bg-card data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:cursor-not-allowed data-disabled:opacity-60",
          className,
        )}
        {...props}
      >
        <CheckboxIndicator>
          <CheckIcon aria-hidden strokeWidth={3} className="size-3" />
        </CheckboxIndicator>
      </CheckboxPrimitive>
    </span>
  );
}

export { Checkbox };
