/** The part's outline. The SVG comes from a customer's file, so it is only ever an <img>. */
export function PartThumbnail({
  part,
  className = "size-20",
}: {
  part: { name: string; svgUrl: string | null };
  className?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-md border border-line bg-background p-2 ${className}`}
    >
      {part.svgUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, signed and already tiny
        <img
          src={part.svgUrl}
          alt={`Outline of ${part.name}`}
          className="size-full object-contain"
        />
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden className="size-8 fill-none stroke-muted">
          <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5m8 4.5v9" />
        </svg>
      )}
    </div>
  );
}
