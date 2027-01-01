import {
  Progress as ProgressPrimitive,
  ProgressIndicator,
  ProgressTrack,
} from "@ui-sdk/react/progress";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

function Progress({
  className,
  ...props
}: Omit<ComponentProps<typeof ProgressPrimitive>, "className"> & { className?: string }) {
  return (
    <ProgressPrimitive className={cn("w-full", className)} {...props}>
      <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <ProgressIndicator className="h-full bg-primary transition-[width]" />
      </ProgressTrack>
    </ProgressPrimitive>
  );
}

export { Progress };
