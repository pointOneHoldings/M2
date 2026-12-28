import { readdir, readFile } from "node:fs/promises";

/** The newest email to this address, from the log driver's outbox. */
export async function latestEmail(to: string, subject: RegExp) {
  for (const name of (await readdir(".data/outbox")).sort().reverse()) {
    const text = await readFile(`.data/outbox/${name}`, "utf8");
    if (text.startsWith(`To: ${to}\n`) && subject.test(text)) return text;
  }
  throw new Error(`No email to ${to}`);
}
