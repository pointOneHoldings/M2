import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const alertVariants = cva("rounded-lg border px-4 py-3 text-sm", {
  variants: {
    variant: {
      default: "bg-card text-card-foreground",
      muted: "border-transparent bg-muted",
      warning: "border-amber-200 bg-amber-50",
      destructive: "border-destructive/40 bg-card text-destructive",
    },
  },
  defaultVariants: { variant: "default" },
});

/** Read out as soon as it appears. Pass `role="status"` to wait for a pause instead. */
function Alert({
  className,
  variant,
  ...props
}: ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("font-medium", className)} {...props} />;
}

function AlertDescription({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-description" className={cn("mt-1", className)} {...props} />;
}

export { Alert, AlertDescription, AlertTitle };
