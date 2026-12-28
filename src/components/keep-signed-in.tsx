"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

/** Renews the session cookie once per visit. Pages can't, because rendering can't set cookies. */
export function KeepSignedIn() {
  useEffect(() => {
    authClient.getSession().catch(() => {});
  }, []);
  return null;
}
