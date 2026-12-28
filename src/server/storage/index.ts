import { env } from "@/server/env";
import { LocalStorage } from "./local";
import type { Storage } from "./types";
import { VercelBlobStorage } from "./vercel-blob";

/** Set only when files are kept on this machine. */
export function localStorage() {
  const { STORAGE_DRIVER, LOCAL_STORAGE_DIR, APP_URL, AUTH_SECRET } = env();
  if (STORAGE_DRIVER !== "local") return null;
  return new LocalStorage({ dir: LOCAL_STORAGE_DIR, appUrl: APP_URL, secret: AUTH_SECRET });
}

export const storage = (): Storage => localStorage() ?? new VercelBlobStorage();
