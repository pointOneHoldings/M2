"use client";

import { useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";

export type FormResult = { error: string } | { message: string };

/** Submits to a server action and keeps what was typed when it's refused. */
export function ActionForm({
  action,
  submitLabel,
  variant,
  confirm,
  clearOnSuccess,
  className = "space-y-5",
  children,
}: {
  action: (form: FormData) => Promise<FormResult>;
  submitLabel: string;
  variant?: "default" | "outline";
  /** What to ask before sending, for steps that can't be taken back. */
  confirm?: (form: FormData) => string;
  /** For forms that add things, so the next one starts empty. */
  clearOnSuccess?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const [result, setResult] = useState<FormResult>();
  const [question, setQuestion] = useState<string>();
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    if (confirm && !question) return setQuestion(confirm(form));
    setQuestion(undefined);
    setResult(undefined);
    startTransition(async () => {
      const next = await action(form);
      if (clearOnSuccess && "message" in next) element.reset();
      startTransition(() => setResult(next));
    });
  }

  return (
    <form onSubmit={submit} onChange={() => setQuestion(undefined)} className={className}>
      {children}
      {result && "error" in result && <ErrorText>{result.error}</ErrorText>}
      {result && "message" in result && (
        <p role="status" className="text-sm text-muted-foreground">
          {result.message}
        </p>
      )}
      {question && (
        <p role="status" className="text-sm">
          {question}
        </p>
      )}
      <Button type="submit" variant={variant} disabled={pending}>
        {question ? "Yes, send it" : submitLabel}
      </Button>
    </form>
  );
}
