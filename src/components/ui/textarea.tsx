import { Textarea as TextareaPrimitive } from "@ui-sdk/react/textarea";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

function Textarea({
  className,
  ...props
}: Omit<ComponentProps<typeof TextareaPrimitive>, "className"> & { className?: string }) {
  return (
    <TextareaPrimitive
      className={cn(
        "block w-full rounded-md border border-input bg-card px-3 py-2 text-base font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
