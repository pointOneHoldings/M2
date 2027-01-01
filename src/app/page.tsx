import { Uploader } from "@/features/parts/uploader";
import { siteConfig } from "@/lib/site";

/** The store opens straight into a quote. */
export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl py-8 sm:py-12">
      <div className="mb-10 text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Custom metal parts, priced instantly
        </h1>
        <p className="mt-4 text-lg text-muted-foreground text-balance">{siteConfig.description}</p>
      </div>
      <Uploader />
      <p className="mt-6 text-center text-sm text-muted-foreground text-balance">
        Flat sheet, bent sheet and tube get a price right away. If your part needs a closer look,
        you can ask for a custom quote after uploading it.
      </p>
    </div>
  );
}
