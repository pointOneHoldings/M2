"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { ErrorText } from "@/components/ui";
import { messageOf } from "./client";
import { removePart, renamePart } from "./actions";
import type { PartView } from "./part";
import { PartCard } from "./part-card";

const OFFLINE = messageOf(null);

export function LibraryPart({ part }: { part: PartView }) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  return (
    <PartCard part={part} onChange={refresh}>
      <LibraryControls part={part} />
    </PartCard>
  );
}

function LibraryControls({ part }: { part: PartView }) {
  const [mode, setMode] = useState<"view" | "rename" | "remove">("view");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const close = () => {
    setMode("view");
    setError(undefined);
  };
  const link = "text-accent underline disabled:opacity-60";

  if (mode === "rename")
    return (
      <form
        className="flex flex-wrap items-center gap-3 text-sm"
        action={async (form) => {
          const result = await renamePart(part.id, String(form.get("name"))).catch(
            (): { error?: string } => ({ error: OFFLINE }),
          );
          if (result.error) setError(result.error);
          else close();
        }}
      >
        <input
          name="name"
          aria-label="Part name"
          defaultValue={part.name}
          required
          maxLength={100}
          autoFocus
          className="h-9 rounded-md border border-line px-2"
        />
        <button type="submit" className={link}>
          Save
        </button>
        <button type="button" onClick={close} className={link}>
          Cancel
        </button>
        {error && <ErrorText>{error}</ErrorText>}
      </form>
    );

  if (mode === "remove")
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>Remove this part from your library?</span>
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => removePart(part.id).catch(() => setError(OFFLINE)))}
          className="text-danger underline disabled:opacity-60"
        >
          Remove
        </button>
        <button type="button" onClick={close} className={link}>
          Keep
        </button>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    );

  return (
    <div className="flex gap-4 text-sm">
      {part.status === "ready" && (
        <button type="button" onClick={() => setMode("rename")} className={link}>
          Rename
        </button>
      )}
      <button type="button" onClick={() => setMode("remove")} className={link}>
        Remove
      </button>
    </div>
  );
}
