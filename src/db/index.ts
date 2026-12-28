import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";

function connect() {
  return drizzle(new Pool({ connectionString: env().DATABASE_URL, max: 10 }), { schema });
}

export type Database = ReturnType<typeof connect>;
/** A database or an open transaction: take this in functions that may run inside one. */
export type Queryable = Pick<
  Database,
  "select" | "selectDistinct" | "insert" | "update" | "delete" | "execute" | "query"
>;

// Kept on globalThis so that hot reloads in development don't open new pools.
const store = globalThis as typeof globalThis & { m2Database?: Database };
export const db = () => (store.m2Database ??= connect());

export * from "./schema";
