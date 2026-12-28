import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";

function connect() {
  const pool = new Pool({
    connectionString: env().DATABASE_URL,
    max: 10,
    // Without this, a request waits forever once every connection is taken.
    connectionTimeoutMillis: 10_000,
  });
  // The pool replaces dropped connections, but Node exits if nobody handles this event.
  pool.on("error", (error) => console.error("Idle database connection dropped", error));
  return drizzle(pool, { schema });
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
