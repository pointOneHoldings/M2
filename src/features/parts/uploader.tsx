"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { Item } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { startParts } from "./actions";
import { messageOf, putFile, requestAnalysis } from "./client";
import { MAX_FILES_AT_ONCE, type PartView } from "./part";
import { PartCard } from "./part-card";

/** The CAD reader works on a few files at a time, and one that waits too long there fails. */
const MEASURED_AT_ONCE = 3;

type Item = {
  key: string;
  file: File;
  /** Set once the file has arrived, so trying again only measures it. */
  partId?: string;
};

type Upload = Item &
  (
    | { state: "uploading"; progress: number }
    | { state: "measuring" }
    | { state: "failed"; message: string; canRetry: boolean }
    | { state: "done"; part: PartView }
  );

/** The front door: drop files, watch them upload, check the size, configure. */
export function Uploader() {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [notice, setNotice] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [takeTurn] = useState(() => limitTo(MEASURED_AT_ONCE));

  // Files that haven't been measured aren't in the library yet, so leaving would lose them.
  const unfinished = uploads.some((upload) =>
    upload.state === "failed" ? upload.canRetry : upload.state !== "done",
  );
  useEffect(() => {
    if (!unfinished) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unfinished]);

  const update = useCallback((next: Upload) => {
    setUploads((all) => all.map((upload) => (upload.key === next.key ? next : upload)));
  }, []);

  async function measure(item: Item, partId: string) {
    update({ ...item, partId, state: "measuring" });
    try {
      update({ ...item, state: "done", part: await takeTurn(() => requestAnalysis(partId)) });
    } catch (error) {
      update({ ...item, partId, state: "failed", message: messageOf(error), canRetry: true });
    }
  }

  async function send(items: Item[]) {
    try {
      const started = await startParts(
        items.map(({ file }) => ({ name: file.name, sizeBytes: file.size })),
      );
      await Promise.all(
        items.map(async (item, index) => {
          const start = started[index];
          if ("error" in start)
            return update({ ...item, state: "failed", message: start.error, canRetry: false });
          try {
            await putFile(start.upload, item.file, (progress) =>
              update({ ...item, state: "uploading", progress }),
            );
          } catch (error) {
            return update({ ...item, state: "failed", message: messageOf(error), canRetry: true });
          }
          await measure(item, start.partId);
        }),
      );
    } catch (error) {
      for (const item of items)
        update({ ...item, state: "failed", message: messageOf(error), canRetry: true });
    }
  }

  function add(list: FileList | null) {
    const all = Array.from(list ?? []);
    const files = all.filter((file) => file.size > 0).slice(0, MAX_FILES_AT_ONCE);
    setNotice(
      all.length > MAX_FILES_AT_ONCE
        ? `We took the first ${MAX_FILES_AT_ONCE} files. Add the rest once these are done.`
        : files.length < all.length
          ? `Skipped because it's empty: ${all
              .filter((file) => file.size === 0)
              .map((file) => file.name)
              .join(", ")}`
          : undefined,
    );
    if (files.length === 0) return;
    const items = files.map((file) => ({ key: crypto.randomUUID(), file }));
    setUploads((current) => [
      ...items.map((item) => ({ ...item, state: "uploading" as const, progress: 0 })),
      ...current,
    ]);
    void send(items);
  }

  function retry({ key, file, partId }: Upload) {
    if (partId) return void measure({ key, file }, partId);
    update({ key, file, state: "uploading", progress: 0 });
    void send([{ key, file }]);
  }

  return (
    <div className="space-y-4 text-left">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          add(event.dataTransfer.files);
        }}
        className={`flex flex-col items-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors ${
          dragging ? "border-primary bg-primary/5" : "bg-card"
        }`}
      >
        <p className="text-lg font-medium">Drop your part files here</p>
        <p className="mt-1 mb-5 text-sm text-muted-foreground">
          STEP or DXF, up to {MAX_FILES_AT_ONCE} files of 50 MB each. One part per file.
        </p>
        <Button onClick={() => input.current?.click()}>Choose files</Button>
        <input
          ref={input}
          type="file"
          multiple
          accept=".step,.stp,.dxf"
          aria-label="Part files"
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            add(event.target.files);
            event.target.value = ""; // So the same file can be picked again.
          }}
        />
      </div>
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {uploads.length > 0 && (
        <ul className="space-y-3" aria-label="Your uploads">
          {uploads.map((upload) => (
            <li key={upload.key}>
              {upload.state === "done" ? (
                <DoneCard upload={upload} onChange={update} />
              ) : (
                <UploadRow upload={upload} onRetry={() => retry(upload)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {uploads.some((upload) => upload.state === "done") && (
        <p className="text-sm text-muted-foreground">
          We keep these in{" "}
          <Link href="/parts" className="text-primary underline underline-offset-4">
            your parts
          </Link>
          .
        </p>
      )}
    </div>
  );
}

/** Runs what it's given, with at most `count` going at once. The rest wait in order. */
function limitTo(count: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T,>(work: () => Promise<T>): Promise<T> => {
    if (running < count) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

function DoneCard({
  upload,
  onChange,
}: {
  upload: Extract<Upload, { state: "done" }>;
  onChange: (upload: Upload) => void;
}) {
  const changePart = useCallback(
    (part: PartView) => onChange({ ...upload, part }),
    [upload, onChange],
  );
  return <PartCard part={upload.part} onChange={changePart} />;
}

function UploadRow({
  upload,
  onRetry,
}: {
  upload: Exclude<Upload, { state: "done" }>;
  onRetry: () => void;
}) {
  return (
    <Item className="gap-4 text-base">
      <div className="min-w-48 flex-1 space-y-2">
        <p className="font-medium break-words">{upload.file.name}</p>
        {upload.state === "failed" ? (
          <ErrorText>{upload.message}</ErrorText>
        ) : upload.state === "measuring" ? (
          <p className="text-sm text-muted-foreground">Measuring your part…</p>
        ) : (
          <Progress max={1} value={upload.progress} aria-label={`Uploading ${upload.file.name}`} />
        )}
      </div>
      {upload.state === "failed" && upload.canRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Item>
  );
}
