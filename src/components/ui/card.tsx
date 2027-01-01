import { renderElement, type PartProps } from "@ui-sdk/react/primitive";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A section, unless `render` names a better element, such as `<aside />`. */
function Card({
  className,
  render,
  ...props
}: Omit<PartProps<"section">, "className"> & { className?: string }) {
  return renderElement(
    "section",
    {
      "data-slot": "card",
      className: cn(
        "flex flex-col gap-4 rounded-lg border bg-card py-6 text-card-foreground",
        className,
      ),
      ...props,
    },
    render,
  );
}

function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="card-header" className={cn("flex flex-col gap-1 px-6", className)} {...props} />
  );
}

/** A second-level heading. A card that is the whole page passes `render={<h1 />}`. */
function CardTitle({
  className,
  render = <h2 />,
  ...props
}: Omit<PartProps<"h2">, "className"> & { className?: string }) {
  return renderElement(
    "h2",
    {
      "data-slot": "card-title",
      className: cn("text-lg font-semibold [h1&]:text-2xl [h1&]:tracking-tight", className),
      ...props,
    },
    render,
  );
}

function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-6", className)} {...props} />;
}

function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center gap-3 px-6", className)}
      {...props}
    />
  );
}

export { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle };
