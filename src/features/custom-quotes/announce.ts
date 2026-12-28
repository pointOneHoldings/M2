import "server-only";
import { siteConfig } from "@/lib/site";
import { sendEmail } from "@/server/email";
import { env } from "@/server/env";
import { getAnnouncement } from "./store";

/** Emails the admins about a new request. Never throws: the request is already saved. */
export async function announceRequest(requestId: string) {
  try {
    const request = await getAnnouncement(requestId);
    if (!request) return;
    const { partName, quantity, contactName, emails } = request;
    const text = `${contactName} wants a price for ${quantity} of ${partName}.\n\nAnswer here: ${env().APP_URL}/admin/quotes/${requestId}\n\n${siteConfig.name}`;
    await Promise.all(
      emails.map((to) => sendEmail({ to, subject: `Quote request: ${partName}`, text })),
    );
  } catch (error) {
    console.error("Couldn't announce custom quote request", requestId, error);
  }
}
