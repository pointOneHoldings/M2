/** Admin actions that sit next to what they change. */
"use client";
import { useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "./action-result";
import { sendEmailsAgain, undoShipment } from "./admin-actions";

function LinkAction({ label, action }: { label: string; action: () => Promise<ActionResult> }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ActionResult>(null);
  return (
    <>
      <Button
        variant="link"
        size="inline"
        disabled={pending}
        onClick={() => startTransition(async () => setError(await action()))}
      >
        {label}
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}

export const RemoveShipment = ({
  orderId,
  shipmentId,
}: {
  orderId: string;
  shipmentId: string;
}) => (
  <LinkAction label="Wrong number, remove it" action={() => undoShipment(orderId, shipmentId)} />
);

export const SendEmailsAgain = ({ orderId }: { orderId: string }) => (
  <p className="mt-2 text-sm">
    <LinkAction label="Send again" action={() => sendEmailsAgain(orderId)} />
  </p>
);
