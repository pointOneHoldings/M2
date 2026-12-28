/** Checks the settings when the server starts, so a bad deploy fails before it takes a request. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { env } = await import("@/server/env");
  env();
}
