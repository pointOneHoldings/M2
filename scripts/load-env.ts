/**
 * Import first in every script: loads .env.local the way Next.js does. Not in production, where a
 * forgotten setting must stop the script rather than come from someone's own machine.
 */
import nextEnv from "@next/env";

if (process.env.NODE_ENV !== "production") nextEnv.loadEnvConfig(process.cwd(), true);
