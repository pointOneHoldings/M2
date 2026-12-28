/** Import first in every script: loads .env.local the way Next.js does. */
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
