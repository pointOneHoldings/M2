/** Where to go after signing in. Only paths on this site: anything else could be a phishing link. */
export function safeNextPath(value: string | string[] | undefined, fallback = "/account") {
  if (typeof value !== "string") return fallback;
  const base = "http://site.invalid";
  try {
    const url = new URL(value, base);
    const path = url.pathname + url.search + url.hash;
    return value.startsWith("/") && url.origin === base && !path.startsWith("//") ? path : fallback;
  } catch {
    return fallback;
  }
}
