import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { buttonClass, Card } from "@/components/ui";
import { MAX_CART_LINES } from "@/features/cart/cart";
import { CartLine } from "@/features/cart/cart-line";
import { GUEST_COOKIE } from "@/features/cart/guest-choice";
import { getCart, type Cart } from "@/features/cart";
import { SignInChoice } from "@/features/cart/sign-in-choice";
import { CheckoutForm } from "@/features/orders/checkout-form";
import { lastDelivery } from "@/features/orders/queries";
import { formatCents, plural } from "@/lib/format";
import { siteConfig } from "@/lib/site";
import { env } from "@/server/env";
import { getCurrentUser } from "@/server/session";
import { storage } from "@/server/storage";

export const metadata: Metadata = { title: "Cart" };

export default async function CartPage() {
  const user = await getCurrentUser();
  const cart = user && (await getCart(user.id));
  if (!cart || cart.blocker === "empty") {
    return (
      <Card className="mx-auto max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Your cart is empty</h1>
        <p className="mt-2 mb-6 text-muted">Upload a part to see its price.</p>
        <Link href="/" className={buttonClass()}>
          Upload a part
        </Link>
      </Card>
    );
  }

  const asked = (await cookies()).has(GUEST_COOKIE);
  if (user.isGuest && !asked)
    return <SignInChoice lines={cart.lines.length} subtotalCents={cart.subtotalCents} />;

  const last = await lastDelivery(user.id);
  const lines = await Promise.all(
    cart.lines.map(async (line) => ({
      itemId: line.itemId,
      partId: line.quote.partId,
      partName: line.partName,
      description: line.description,
      sizeIn: line.quote.unitSizeIn,
      svgUrl: line.svgKey && (await storage().signDownload({ key: line.svgKey })),
      quantity: line.quote.quantity,
      unitPriceCents: line.quote.unitPriceCents,
      totalCents: line.quote.totalCents,
      isCustom: line.source === "custom",
      agreedShippingCents: line.quote.shippingCents,
      expired: line.expired,
    })),
  );
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section>
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Cart</h1>
          <Link href="/" className="text-sm text-accent underline">
            Add another part
          </Link>
        </div>
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {lines.map((line) => (
            <CartLine key={line.itemId} line={line} />
          ))}
        </ul>
        <div className="mt-4 flex justify-between font-semibold tabular-nums">
          <span>Subtotal</span>
          <span>{formatCents(cart.subtotalCents)}</span>
        </div>
        <p className="mt-1 text-sm text-muted">
          Ready to ship in about {plural(cart.productionDays, "business day")}.
        </p>
      </section>
      {cart.blocker ? (
        <Blocked cart={cart} />
      ) : (
        <CheckoutForm
          subtotalCents={cart.subtotalCents}
          productionDays={cart.productionDays}
          shipping={cart.shipping}
          taxAdded={env().STRIPE_TAX === "on" && env().PAYMENT_DRIVER === "stripe"}
          saved={last ?? { contactEmail: user.isGuest ? "" : user.email, address: {} }}
        />
      )}
    </div>
  );
}

function Blocked({ cart }: { cart: Cart }) {
  const { subtotalCents, minOrderCents } = cart;
  return (
    <Card role="status">
      <h2 className="font-semibold">
        {cart.blocker === "too_many" && `An order holds up to ${MAX_CART_LINES} parts`}
        {cart.blocker === "expired" && "A price has expired"}
        {cart.blocker === "above_maximum" && "This order is too large to pay for online"}
        {cart.blocker === "no_rates" && "We can't take orders right now"}
        {cart.blocker === "below_minimum" && `Orders start at ${formatCents(minOrderCents)}`}
        {cart.blocker === "needs_freight" && "This order needs freight shipping"}
      </h2>
      <p className="mt-2 text-sm text-muted">
        {cart.blocker === "too_many" &&
          `Remove ${cart.lines.length - MAX_CART_LINES} to check out, and order the rest separately.`}
        {cart.blocker === "expired" && "Update or remove the marked part to check out."}
        {cart.blocker === "above_maximum" && (
          <>
            Write to{" "}
            <a
              href={`mailto:${siteConfig.supportEmail}?subject=Large%20order`}
              className="text-accent underline"
            >
              {siteConfig.supportEmail}
            </a>{" "}
            and we&apos;ll arrange it with you, or split it into smaller orders.
          </>
        )}
        {cart.blocker === "no_rates" && "Your cart is saved. Please come back a little later."}
        {cart.blocker === "below_minimum" &&
          `Add ${formatCents(minOrderCents - subtotalCents)} more to check out. Raising a quantity often lowers the price of each part.`}
        {cart.blocker === "needs_freight" && (
          <>
            It&apos;s too large or heavy for parcel carriers. Write to{" "}
            <a
              href={`mailto:${siteConfig.supportEmail}?subject=Freight%20quote`}
              className="text-accent underline"
            >
              {siteConfig.supportEmail}
            </a>{" "}
            with your part names and ZIP code for a freight price, or order fewer parts at a time.
          </>
        )}
      </p>
    </Card>
  );
}
