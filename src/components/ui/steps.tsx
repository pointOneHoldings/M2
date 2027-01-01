import { Button } from "@ui-sdk/react/button";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** How far along something is. Name it with `aria-label`. */
function Steps({ className, ...props }: ComponentProps<"ol">) {
  return <ol className={cn("flex gap-2 text-sm", className)} {...props} />;
}

/** One step. With `onOpen` it's a button that goes there. */
function Step({
  reached,
  current,
  onOpen,
  disabled,
  children,
}: {
  reached: boolean;
  current: boolean;
  onOpen?: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const shared = {
    "aria-current": current ? ("step" as const) : undefined,
    className: cn(
      "block w-full border-t-4 pt-2 text-left",
      reached ? "border-primary font-medium" : "text-muted-foreground",
      onOpen && "font-medium text-foreground disabled:cursor-not-allowed",
      disabled && "text-muted-foreground",
    ),
  };
  return (
    <li className="min-w-0 flex-1">
      {onOpen ? (
        <Button {...shared} disabled={disabled} onClick={onOpen}>
          {children}
        </Button>
      ) : (
        <div {...shared}>{children}</div>
      )}
    </li>
  );
}

export { Step, Steps };
