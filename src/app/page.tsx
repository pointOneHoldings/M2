import { siteConfig } from "@/lib/site";

/** The upload box replaces this page: the store opens straight into a quote. */
export default function HomePage() {
  return (
    <div className="mx-auto max-w-2xl py-16 text-center">
      <h1 className="text-4xl font-semibold tracking-tight text-balance">
        Custom metal parts, priced instantly
      </h1>
      <p className="mt-4 text-lg text-muted text-balance">{siteConfig.description}</p>
    </div>
  );
}
