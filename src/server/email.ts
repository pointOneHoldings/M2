import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { siteConfig } from "@/lib/site";
import { env } from "@/server/env";

export type Email = {
  to: string;
  subject: string;
  text: string;
  /** Resend drops a second email with the same key for a day, as after a timeout. */
  key?: string;
};

export async function sendEmail({ key, ...email }: Email) {
  const { EMAIL_DRIVER, EMAIL_FROM, RESEND_API_KEY } = env();
  if (EMAIL_DRIVER === "log") {
    const file = path.join(".data/outbox", `${Date.now()}-${crypto.randomUUID()}.txt`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `To: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n`);
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${RESEND_API_KEY}`,
      ...(key && { "idempotency-key": key }),
    },
    body: JSON.stringify({ from: EMAIL_FROM, reply_to: siteConfig.supportEmail, ...email }),
    signal: AbortSignal.timeout(10_000),
  });
  if (response.ok) return;
  const problem = await response.text();
  // The key was used with other words, so an earlier try did go out.
  if (response.status === 409 && problem.includes("invalid_idempotent_request")) return;
  throw new Error(`Email was not sent: ${response.status} ${problem}`);
}
