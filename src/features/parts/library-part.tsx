"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
        <Input
          name="name"
          aria-label="Part name"
          defaultValue={part.name}
          required
          maxLength={100}
          autoFocus
          className="h-9 w-56"
        />
        <Button type="submit" variant="link" size="inline">
          Save
        </Button>
        <Button variant="link" size="inline" onClick={close}>
          Cancel
        </Button>
        {error && <ErrorText>{error}</ErrorText>}
      </form>
    );

  if (mode === "remove")
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>Remove this part from your library?</span>
        <Button
          variant="link"
          size="inline"
          disabled={pending}
          onClick={() => startTransition(() => removePart(part.id).catch(() => setError(OFFLINE)))}
          className="text-destructive"
        >
          Remove
        </Button>
        <Button variant="link" size="inline" onClick={close}>
          Keep
        </Button>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    );

  return (
    <div className="flex gap-4 text-sm">
      {part.status === "ready" && (
        <Button variant="link" size="inline" onClick={() => setMode("rename")}>
          Rename
        </Button>
      )}
      <Button variant="link" size="inline" onClick={() => setMode("remove")}>
        Remove
      </Button>
    </div>
  );
}
