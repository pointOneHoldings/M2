"use client";

import { useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
}: {
  orderId: string;
  status: OrderStatus;
  jobSent: boolean;
  hasJobAddress: boolean;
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
    variant?: "default" | "outline" | "destructive",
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
        button("Approve for production", () => approveOrder(orderId), "default")}
      {status === "paid" &&
        hasJobAddress &&
        button("Send to the shop", () => sendToShop(orderId), "default")}
      {status === "paid" &&
        button(
          "Mark as in production",
          () => markInProduction(orderId),
          hasJobAddress ? "outline" : "default",
        )}
      {status === "shipped" &&
        button("Mark as delivered", () => confirmDelivery(orderId), "default")}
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
          () => sendToShop(orderId),
          "outline",
        )}
      {canRefund &&
        (refunding ? (
          <Alert
            role="group"
            aria-label="Cancel and refund"
            className="space-y-3 border-destructive"
          >
            <p>
              This returns the full payment to the customer and can&apos;t be undone.
              {jobSent && " The shop gets an email to stop, but call them too."}
            </p>
            {button("Refund in full", () => cancelAndRefund(orderId), "destructive")}
            <Button
              className="w-full"
              variant="outline"
              autoFocus
              disabled={pending}
              onClick={() => setRefunding(false)}
            >
              Keep the order
            </Button>
          </Alert>
        ) : (
          <Button
            className="w-full"
            variant="outline"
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
