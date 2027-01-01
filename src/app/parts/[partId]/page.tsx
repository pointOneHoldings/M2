import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { quantitySchema } from "@/contracts/configuration";
import { getCartItem } from "@/features/cart";
import { Configurator } from "@/features/configurator/configurator";
import { CustomQuoteForm } from "@/features/configurator/custom-quote-form";
import { latestQuoteRequest } from "@/features/custom-quotes";
import { LibraryPart } from "@/features/parts/library-part";
import { getPart, parsePartId } from "@/features/parts/queries";
import { getPartOptions } from "@/features/pricing";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Configure part" };

const searchSchema = z.object({
  quantity: z.coerce.number().pipe(quantitySchema).optional().catch(undefined),
  /** The cart line being edited. */
  item: z.uuid().optional().catch(undefined),
});

export default async function PartPage({ params, searchParams }: PageProps<"/parts/[partId]">) {
  const partId = parsePartId((await params).partId);
  const { quantity, item } = searchSchema.parse(await searchParams);
  const user = await getCurrentUser();
  if (!partId || !user) notFound();
  const [part, cartItem, request] = await Promise.all([
    getPart({ partId, ownerId: user.id, evenIfRemoved: true }),
    item ? getCartItem(item) : null,
    latestQuoteRequest(partId, user.id),
  ]);
  if (!part) notFound();
  const editing = cartItem?.partId === partId ? cartItem : null;
  if (part.removed && !editing) redirect("/parts");

  const heading = (
    <div>
      <Link href="/parts" className="text-sm text-primary underline underline-offset-4">
        Your parts
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight break-words">{part.name}</h1>
    </div>
  );
  const options =
    part.status === "ready" ? await getPartOptions({ partId, ownerId: user.id }) : null;
  const contact = user.isGuest ? { name: "", email: "" } : { name: user.name, email: user.email };
  if (part.status !== "ready" || !options)
    return (
      <div className="space-y-6">
        {heading}
        {(part.status !== "failed" || part.error.retryable) && <LibraryPart part={part} />}
        {part.status === "failed" && (
          <div className="max-w-xl">
            <CustomQuoteForm
              partId={partId}
              quantity={quantity ?? 1}
              reasons={part.error.retryable ? [] : [part.error.message]}
              contact={contact}
              request={request}
              onBack={null}
            />
          </div>
        )}
      </div>
    );

  // A person's quote has nothing to choose, so editing its line starts from the part instead.
  const quoted = editing?.configuration.process === "custom" ? null : editing?.configuration;
  return (
    <div className="space-y-6">
      {heading}
      <Configurator
        // Measured again: start over with the new size.
        key={part.measuredAt}
        part={part}
        options={options}
        saved={quoted ?? part.configuration}
        // The cart's own quantity, because the address may be from before the last update.
        initialQuantity={editing?.quantity ?? quantity ?? 1}
        cartItemId={editing && item ? item : null}
        contact={contact}
        request={request}
      />
    </div>
  );
}
