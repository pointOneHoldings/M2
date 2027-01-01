import { renderElement, type PartProps } from "@ui-sdk/react/primitive";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** One thing in a list. To make the whole row open something, pass `render={<Link … />}`. */
function Item({
  className,
  render,
  ...props
}: Omit<PartProps<"div">, "className"> & { className?: string }) {
  return renderElement(
    "div",
    {
      "data-slot": "item",
      className: cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card p-4 text-sm [a&]:hover:bg-accent",
        className,
      ),
      ...props,
    },
    render,
  );
}

function ItemGroup({ className, ...props }: ComponentProps<"ul">) {
  return <ul data-slot="item-group" className={cn("space-y-3", className)} {...props} />;
}

function ItemTitle({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="item-title"
      className={cn("flex-1 text-base font-medium", className)}
      {...props}
    />
  );
}

function ItemDescription({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="item-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Item, ItemDescription, ItemGroup, ItemTitle };
