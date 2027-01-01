/** Pieces for the admin area. */
import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A number box inside a table, named by its row and column. */
export function CellInput({
  error,
  className,
  ...props
}: ComponentProps<typeof Input> & { error?: string }) {
  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      aria-invalid={error ? true : undefined}
      title={error}
      className={cn("h-9 w-16 px-1.5 text-sm tabular-nums", className)}
      {...props}
    />
  );
}

export function PageTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}
