import { Input as InputPrimitive } from "@ui-sdk/react/input";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

function Input({
  className,
  ...props
}: Omit<ComponentProps<typeof InputPrimitive>, "className"> & { className?: string }) {
  return (
    <InputPrimitive
      className={cn(
        "h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-base font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
