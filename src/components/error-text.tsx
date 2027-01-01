/** Something that went wrong, next to what it's about. Screen readers say it at once. */
export function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}
