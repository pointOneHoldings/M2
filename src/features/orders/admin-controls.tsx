"use client";

import { useState, useTransition } from "react";
import { Button, ErrorText } from "@/components/ui";
import {
  addShipment,
  approveOrder,
  cancelAndRefund,
  confirmDelivery,
  markInProduction,
  sendToShop,
} from "./admin-actions";
import type { ActionResult } from "./action-result";
import { ShipmentForm } from "./shipment-form";
import type { OrderStatus } from "./status";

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
  const [error, setError] = useState<ActionResult>(null);
  const [refunding, setRefunding] = useState(false);
  const run = (action: () => Promise<ActionResult>) =>
    startTransition(async () => {
      setError(await action());
      setRefunding(false);
    });
  const button = (
    label: string,
    action: () => Promise<ActionResult>,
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
        button("Send to the shop", () => sendToShop(orderId, false), "primary")}
      {status === "paid" &&
        button(
          "Mark as in production",
          () => markInProduction(orderId),
          hasJobAddress ? "secondary" : "primary",
        )}
      {status === "shipped" &&
        button("Mark as delivered", () => confirmDelivery(orderId), "primary")}
      {canShip && (
        <ShipmentForm
          another={status === "shipped"}
          submit={(shipment) => addShipment(orderId, shipment)}
        />
      )}
      {status === "in_production" &&
        hasJobAddress &&
        button(
          jobSent ? "Send the job again" : "Send to the shop",
          () => sendToShop(orderId, true),
          "secondary",
        )}
      {canRefund &&
        (refunding ? (
          <div className="space-y-3 rounded-md border border-danger p-3 text-sm">
            <p>
              This returns {total} to the customer and can&apos;t be undone.
              {jobSent && " The shop gets an email to stop, but call them too."}
            </p>
            {button(`Refund ${total}`, () => cancelAndRefund(orderId), "primary")}
            <Button
              className="w-full"
              variant="secondary"
              autoFocus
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
