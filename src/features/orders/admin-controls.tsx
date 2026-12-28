"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText, Field } from "@/components/ui";
import {
  addShipment,
  approveOrder,
  cancelAndRefund,
  confirmDelivery,
  markInProduction,
  sendToMachineTop,
  type AdminResult,
} from "./admin-actions";
import { CARRIERS, type OrderStatus } from "./status";

/** The steps open to an admin from this status, with the usual one first. */
export function AdminControls({
  orderId,
  status,
  jobSent,
  hasJobAddress,
  total,
}: {
  orderId: string;
  status: OrderStatus;
  jobSent: boolean;
  hasJobAddress: boolean;
  total: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<AdminResult>(null);
  const [refunding, setRefunding] = useState(false);
  const run = (action: () => Promise<AdminResult>) =>
    startTransition(async () => {
      setError(await action());
      setRefunding(false);
    });
  const button = (
    label: string,
    action: () => Promise<AdminResult>,
    variant?: "primary" | "secondary",
  ) => (
    <Button className="w-full" variant={variant} disabled={pending} onClick={() => run(action)}>
      {label}
    </Button>
  );

  const canShip = status === "in_production" || status === "shipped";
  const canRefund = ["in_review", "paid", "in_production"].includes(status);
  return (
    <div className="space-y-3">
      {status === "in_review" &&
        button("Approve for production", () => approveOrder(orderId), "primary")}
      {status === "paid" &&
        hasJobAddress &&
        button("Send to MachineTop", () => sendToMachineTop(orderId, false), "primary")}
      {status === "paid" &&
        button(
          "Mark as in production",
          () => markInProduction(orderId),
          hasJobAddress ? "secondary" : "primary",
        )}
      {status === "shipped" &&
        button("Mark as delivered", () => confirmDelivery(orderId), "primary")}
      {canShip && (
        <form
          className="space-y-3 border-t border-line pt-3 first:border-0 first:pt-0"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            run(async () => {
              const result = await addShipment(orderId, {
                carrier: String(data.get("carrier")),
                trackingNumber: String(data.get("trackingNumber")),
              });
              if (result === null) form.reset();
              return result;
            });
          }}
        >
          <label className="block text-sm font-medium">
            Carrier
            <select
              name="carrier"
              className="mt-1.5 block h-11 w-full rounded-md border border-line bg-surface px-3 text-base font-normal"
            >
              {CARRIERS.map((carrier) => (
                <option key={carrier}>{carrier}</option>
              ))}
            </select>
          </label>
          <Field label="Tracking number" name="trackingNumber" required maxLength={60} />
          <Button
            type="submit"
            className="w-full"
            variant={status === "shipped" ? "secondary" : "primary"}
            disabled={pending}
          >
            {status === "shipped" ? "Add another box" : "Mark as shipped"}
          </Button>
        </form>
      )}
      {status === "in_production" &&
        hasJobAddress &&
        button(
          jobSent ? "Send the job again" : "Send to MachineTop",
          () => sendToMachineTop(orderId, true),
          "secondary",
        )}
      {canRefund &&
        (refunding ? (
          <div className="space-y-3 rounded-md border border-danger p-3 text-sm">
            <p>
              This returns {total} to the customer and can&apos;t be undone.
              {jobSent && " MachineTop gets an email to stop, but call them too."}
            </p>
            {button(`Refund ${total}`, () => cancelAndRefund(orderId), "primary")}
            <Button
              className="w-full"
              variant="secondary"
              disabled={pending}
              onClick={() => setRefunding(false)}
            >
              Keep the order
            </Button>
          </div>
        ) : (
          <Button
            className="w-full"
            variant="secondary"
            disabled={pending}
            onClick={() => setRefunding(true)}
          >
            Cancel and refund
          </Button>
        ))}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
