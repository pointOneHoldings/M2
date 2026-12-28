/** Small shared pieces. Add to these rather than restyling buttons and fields per feature. */
import type { ComponentProps } from "react";

const buttonStyles = {
  primary: "bg-accent text-white hover:bg-accent-strong",
  secondary: "border border-line bg-surface hover:border-muted",
};

export const buttonClass = (variant: keyof typeof buttonStyles = "primary") =>
  `inline-flex h-11 items-center justify-center rounded-md px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${buttonStyles[variant]}`;

export function Button({
  variant,
  className = "",
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof buttonStyles }) {
  return <button type={type} className={`${buttonClass(variant)} ${className}`} {...props} />;
}

export function Field({
  label,
  hint,
  ...props
}: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input
        className="mt-1.5 block h-11 w-full rounded-md border border-line bg-surface px-3 text-base font-normal"
        {...props}
      />
      {hint && <span className="mt-1.5 block font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function Card({ className = "", ...props }: ComponentProps<"section">) {
  return (
    <section className={`rounded-lg border border-line bg-surface p-6 ${className}`} {...props} />
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}
