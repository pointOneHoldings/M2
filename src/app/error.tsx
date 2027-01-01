"use client";

import { Button } from "@/components/ui/button";

/** Shown when a page breaks, instead of the browser's blank one. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong on our side</h1>
      <p className="mt-2 mb-6 text-muted-foreground">Your parts are safe. Please try again.</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}
