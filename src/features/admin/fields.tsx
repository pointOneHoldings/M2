/** Form pieces for the admin area. */
import type { ComponentProps } from "react";
import { ErrorText } from "@/components/ui";

const boxStyle =
  "rounded-md border border-line bg-surface px-3 font-normal aria-invalid:border-danger disabled:bg-background disabled:text-muted";

export function TextArea({
  label,
  hint,
  ...props
}: ComponentProps<"textarea"> & { label: string; hint?: string }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <textarea rows={3} className={`mt-1.5 block w-full py-2 text-base ${boxStyle}`} {...props} />
      {hint && <span className="mt-1.5 block font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, ...props }: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <select className={`mt-1.5 block h-11 w-full text-base ${boxStyle}`} {...props} />
    </label>
  );
}

export function Checkbox({ label, ...props }: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" className="size-4 accent-accent" {...props} />
      {label}
    </label>
  );
}

/** A labelled number box with its unit and its own error. */
export function NumberField({
  label,
  unit,
  hint,
  error,
  ...props
}: ComponentProps<"input"> & { label: string; unit?: string; hint?: string; error?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        {unit && <span className="font-normal text-muted"> ({unit})</span>}
        <input
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          className={`mt-1.5 block h-11 w-full text-base ${boxStyle}`}
          {...props}
        />
      </label>
      {hint && !error && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      {error && (
        <div className="mt-1.5">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </div>
  );
}

/** A number box inside a table, named by its row and column. */
export function CellInput({
  error,
  className = "w-16",
  ...props
}: ComponentProps<"input"> & { error?: string }) {
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      aria-invalid={error ? true : undefined}
      title={error}
      className={`h-9 text-sm tabular-nums ${boxStyle} px-1.5! ${className}`}
      {...props}
    />
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-md border border-line bg-surface px-4 py-3 text-sm">
      {children}
    </p>
  );
}

export function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block rounded-full border border-line px-2.5 py-0.5 text-xs font-medium text-muted">
      {children}
    </span>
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
