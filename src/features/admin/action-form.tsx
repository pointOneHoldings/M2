"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText } from "@/components/ui";

export type FormResult = { error: string } | { message: string };

/** Submits to a server action and keeps what was typed when it's refused. */
export function ActionForm({
  action,
  submitLabel,
  variant,
  confirm,
  className = "space-y-5",
  children,
}: {
  action: (form: FormData) => Promise<FormResult>;
  submitLabel: string;
  variant?: "primary" | "secondary";
  /** Asks the person to press again before sending, for steps that can't be taken back. */
  confirm?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [result, setResult] = useState<FormResult>();
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirm && !armed) return setArmed(true);
    const form = new FormData(event.currentTarget);
    setArmed(false);
    setResult(undefined);
    startTransition(async () => {
      const next = await action(form);
      startTransition(() => setResult(next));
    });
  }

  return (
    <form onSubmit={submit} onChange={() => setArmed(false)} className={className}>
      {children}
      {result && "error" in result && <ErrorText>{result.error}</ErrorText>}
      {result && "message" in result && (
        <p role="status" className="text-sm text-muted">
          {result.message}
        </p>
      )}
      {armed && (
        <p role="status" className="text-sm">
          {confirm}
        </p>
      )}
      <Button type="submit" variant={variant} disabled={pending}>
        {armed ? "Yes, go ahead" : submitLabel}
      </Button>
    </form>
  );
}
