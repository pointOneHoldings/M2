"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormResult } from "@/features/admin/action-form";
import { money } from "@/features/admin/numbers";
import { siteConfig } from "@/lib/site";
import { sendEmail, type Email } from "@/server/email";
import { env } from "@/server/env";
import { requireAdmin } from "@/server/session";
import { answerSchema, declineSchema, noteSchema } from "./schema";
import { answerRequest, declineRequest, saveNote } from "./store";

/**
 * The answer is saved by now, so a failed email is reported rather than thrown. The page isn't
 * refreshed then, because that would take the form and this message away.
 */
async function notify(email: Email, done: string): Promise<FormResult> {
  try {
    await sendEmail(email);
    refresh();
    return { message: `${done} We emailed ${email.to}.` };
  } catch (error) {
    console.error("Custom quote email failed", error);
    return {
      error: `${done} But the email to ${email.to} didn't send, so write to them yourself.`,
    };
  }
}

const paragraphs = (...lines: (string | false)[]) => lines.filter(Boolean).join("\n\n");

/** `seen` lets the same form send another price without reloading the page. */
export async function sendAnswer(
  requestId: string,
  form: FormData,
): Promise<FormResult & { seen?: string }> {
  await requireAdmin();
  const id = z.uuid().parse(requestId);
  const parsed = answerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const answer = parsed.data;
  const result = await answerRequest(id, answer);
  if ("error" in result) return result;
  const { email, partName, seen } = result.sent;
  const { quantity, unitPriceCents, shippingCents, validDays } = answer;
  const sent = await notify(
    {
      to: email,
      subject: `Your price for ${partName}`,
      text: paragraphs(
        `We priced ${partName}: ${money(unitPriceCents)} each for ${quantity}, ${money(unitPriceCents * quantity)} in total${shippingCents === null ? ", before shipping and tax" : `, plus ${money(shippingCents)} shipping and any tax`}.`,
        answer.reply,
        `See what's included and add it to your cart: ${env().APP_URL}/quotes/${id}`,
        `The price is good for ${validDays} ${validDays === 1 ? "day" : "days"}. Open the link in the browser you sent the request from, or sign in first if you have an account.`,
        siteConfig.name,
      ),
    },
    "Price saved.",
  );
  return { ...sent, seen };
}

export async function sendDecline(requestId: string, form: FormData): Promise<FormResult> {
  await requireAdmin();
  const id = z.uuid().parse(requestId);
  const parsed = declineSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const result = await declineRequest(id, parsed.data);
  if ("error" in result) return result;
  const { email, partName } = result.sent;
  return notify(
    {
      to: email,
      subject: `About your request for ${partName}`,
      text: paragraphs(
        `Thanks for asking us about ${partName}. We aren't able to quote it.`,
        parsed.data.reply,
        siteConfig.name,
      ),
    },
    "Request declined.",
  );
}

export async function saveRequestNote(requestId: string, form: FormData): Promise<FormResult> {
  await requireAdmin();
  const id = z.uuid().parse(requestId);
  const parsed = noteSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await saveNote(id, parsed.data.adminNote);
  refresh();
  return { message: "Saved." };
}
