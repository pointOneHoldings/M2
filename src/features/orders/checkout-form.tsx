"use client";

import { useEffect, useState, useTransition } from "react";
import type { Address } from "@/contracts/address";
import { ErrorText } from "@/components/error-text";
import { SelectField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { ShippingOption } from "@/features/cart";
import { formatCents, formatDate } from "@/lib/format";
import { checkOut } from "./actions";
import { addBusinessDays } from "@/lib/business-days";
import { shippingName } from "./status";
import { US_STATES } from "./us-states";

export type Delivery = { contactEmail: string; address: Partial<Address>; poNumber?: string };

/** Such as `Estimated arrival Jan 12, 2027 to Jan 15, 2027`, if the order is placed now. */
function arrival(productionDays: number, { minDays, maxDays }: ShippingOption) {
  if (minDays === null || maxDays === null) return "We'll agree the delivery date with you";
  const day = (days: number) => formatDate(addBusinessDays(new Date(), productionDays + days));
  const days = minDays === maxDays ? day(maxDays) : `${day(minDays)} to ${day(maxDays)}`;
  return `Estimated arrival ${days}`;
}

const STEPS = ["Address", "Shipping", "Payment"];

export function CheckoutForm({
  subtotalCents,
  productionDays,
  shipping,
  taxAdded,
  saved,
}: {
  subtotalCents: number;
  productionDays: number;
  shipping: ShippingOption[];
  /** Whether the payment page works out sales tax. */
  taxAdded: boolean;
  saved: Delivery;
}) {
  const [step, setStep] = useState(0);
  const [cameBack, setCameBack] = useState(false);
  const [delivery, setDelivery] = useState(saved);
  const [rateId, setRateId] = useState(shipping[0].rateId);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Keeps the button off until the browser has left.
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // The back button can bring this page back exactly as it was.
    const onShow = (event: PageTransitionEvent) => event.persisted && setLeaving(false);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  // A cart change can replace the options while this form is open.
  const chosen = shipping.find((option) => option.rateId === rateId) ?? shipping[0];
  const totalCents = subtotalCents + chosen.priceCents;

  function saveAddress(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    setDelivery({
      contactEmail: text("email"),
      poNumber: text("poNumber"),
      address: {
        name: text("name"),
        company: text("company"),
        line1: text("line1"),
        line2: text("line2"),
        city: text("city"),
        state: text("state"),
        postalCode: text("postalCode"),
        phone: text("phone"),
        country: "US",
      },
    });
    setError(null);
    setStep(1);
  }

  const pay = () =>
    startTransition(async () => {
      const result = await checkOut({
        ...delivery,
        address: delivery.address as Address, // Checked on the server.
        shippingRateId: chosen.rateId,
        expectedTotalCents: totalCents,
      });
      if (!result.ok) return setError(result.message);
      setLeaving(true);
      window.location.assign(result.url);
    });

  const { address } = delivery;
  return (
    <Card>
      <CardContent>
        <ol className="mb-6 flex gap-2 text-sm" aria-label="Checkout steps">
          {STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === step ? "step" : undefined}
              className={`flex-1 border-t-2 pt-2 ${index <= step ? "border-primary font-medium" : "text-muted-foreground"}`}
            >
              {name}
            </li>
          ))}
        </ol>

        {step === 0 ? (
          <form onSubmit={saveAddress} className="space-y-4">
            <TextField
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={200}
              defaultValue={delivery.contactEmail}
              autoFocus={cameBack} // Otherwise the keyboard starts over at the top of the page.
              hint="For your receipt and tracking number"
            />
            <TextField
              label="Full name"
              name="name"
              autoComplete="shipping name"
              required
              maxLength={100}
              defaultValue={address.name}
            />
            <TextField
              label="Company (optional)"
              name="company"
              autoComplete="shipping organization"
              maxLength={100}
              defaultValue={address.company}
            />
            <TextField
              label="Street address"
              name="line1"
              autoComplete="shipping address-line1"
              required
              maxLength={100}
              defaultValue={address.line1}
            />
            <TextField
              label="Apartment, suite or unit (optional)"
              name="line2"
              autoComplete="shipping address-line2"
              maxLength={100}
              defaultValue={address.line2}
            />
            <TextField
              label="City"
              name="city"
              autoComplete="shipping address-level2"
              required
              maxLength={100}
              defaultValue={address.city}
            />
            <div className="grid grid-cols-2 gap-4">
              <SelectField
                label="State"
                name="state"
                autoComplete="shipping address-level1"
                required
                defaultValue={address.state ?? ""}
              >
                <NativeSelectOption value="" disabled>
                  Choose
                </NativeSelectOption>
                {Object.entries(US_STATES).map(([code, name]) => (
                  <NativeSelectOption key={code} value={code}>
                    {name}
                  </NativeSelectOption>
                ))}
              </SelectField>
              <TextField
                label="ZIP code"
                name="postalCode"
                autoComplete="shipping postal-code"
                inputMode="numeric"
                required
                pattern="\d{5}(-\d{4})?"
                title="Five digits, such as 78701"
                defaultValue={address.postalCode}
              />
            </div>
            <TextField
              label="Phone (optional)"
              name="phone"
              type="tel"
              autoComplete="shipping tel"
              maxLength={30}
              defaultValue={address.phone}
              hint="Only if the carrier needs to reach you"
            />
            <TextField
              label="PO number (optional)"
              name="poNumber"
              maxLength={50}
              defaultValue={delivery.poNumber}
            />
            <Button type="submit" className="w-full">
              Continue to shipping
            </Button>
          </form>
        ) : (
          <div className="space-y-5">
            <div className="flex justify-between gap-4 text-sm">
              <address className="text-muted-foreground not-italic">
                {address.name}
                <br />
                {[address.line1, address.line2].filter(Boolean).join(", ")}
                <br />
                {address.city}, {address.state} {address.postalCode}
              </address>
              <Button
                variant="link"
                size="inline"
                className="self-start"
                onClick={() => {
                  setCameBack(true);
                  setStep(0);
                }}
              >
                Change
              </Button>
            </div>
            <div>
              <h2 className="mb-2 text-sm font-medium">Shipping method</h2>
              <RadioGroup
                aria-label="Shipping method"
                className="gap-2"
                value={chosen.rateId}
                onValueChange={(id) => id && setRateId(id)}
              >
                {shipping.map((option) => (
                  <label
                    key={option.rateId}
                    className="flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm has-data-checked:border-primary"
                  >
                    <RadioGroupItem value={option.rateId} autoFocus={option === chosen} />
                    <span className="flex-1">
                      <span className="font-medium">{shippingName(option)}</span>
                      <span className="block text-muted-foreground">
                        {arrival(productionDays, option)}
                        {option.boxes > 1 && `, in ${option.boxes} boxes`}
                      </span>
                    </span>
                    <span className="tabular-nums">{formatCents(option.priceCents)}</span>
                  </label>
                ))}
              </RadioGroup>
            </div>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 border-t pt-4 text-sm tabular-nums">
              <dt>Parts</dt>
              <dd className="text-right">{formatCents(subtotalCents)}</dd>
              <dt>Shipping</dt>
              <dd className="text-right">{formatCents(chosen.priceCents)}</dd>
              <dt className="pt-1.5 text-base font-semibold">Total{taxAdded && " before tax"}</dt>
              <dd className="pt-1.5 text-right text-base font-semibold">
                {formatCents(totalCents)}
              </dd>
            </dl>
            {taxAdded && (
              <p className="text-sm text-muted-foreground">
                Any sales tax is added on the next page.
              </p>
            )}
            <Button className="w-full" disabled={pending || leaving} onClick={pay}>
              {pending || leaving ? "Opening the payment page…" : "Continue to payment"}
            </Button>
          </div>
        )}
        {error && (
          <div className="mt-4">
            <ErrorText>{error}</ErrorText>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
