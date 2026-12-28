import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { quantitySchema } from "@/contracts/configuration";
import { getCartItem } from "@/features/cart/queries";
import { Configurator } from "@/features/configurator/configurator";
import { latestQuoteRequest } from "@/features/configurator/queries";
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
  const part = partId && user && (await getPart(partId, user.id));
  if (!part) notFound();

  const heading = (
    <div>
      <Link href="/parts" className="text-sm text-accent underline">
        Your parts
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight break-words">{part.name}</h1>
    </div>
  );
  const options =
    part.status === "ready" ? await getPartOptions({ partId, ownerId: user.id }) : null;
  if (part.status !== "ready" || !options)
    return (
      <div className="space-y-6">
        {heading}
        <LibraryPart part={part} />
      </div>
    );

  const [cartItem, request] = await Promise.all([
    item ? getCartItem(item) : null,
    latestQuoteRequest(partId, user.id),
  ]);
  const editing = cartItem?.partId === partId ? cartItem : null;
  return (
    <div className="space-y-6">
      {heading}
      <Configurator
        part={part}
        options={options}
        saved={editing?.configuration ?? part.configuration}
        initialQuantity={quantity ?? editing?.quantity ?? 1}
        cartItemId={editing && item ? item : null}
        contact={user.isGuest ? { name: "", email: "" } : { name: user.name, email: user.email }}
        openRequestId={request && request.status !== "declined" ? request.id : null}
      />
    </div>
  );
}
