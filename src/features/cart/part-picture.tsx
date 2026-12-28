/** Previews are drawn from customer files, so they're only ever shown as an image. */
export function PartPicture({ url, name }: { url: string | null; name: string }) {
  return (
    <div className="flex size-20 shrink-0 items-center justify-center rounded-md border border-line bg-background p-2">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private link that expires
        <img src={url} alt={`Outline of ${name}`} className="max-h-full max-w-full" />
      ) : (
        <span className="text-xs text-muted">No preview</span>
      )}
    </div>
  );
}
