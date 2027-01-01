import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../../src/db/schema";
import { seedCatalog } from "../../src/db/seed";
import { resetDatabase } from "../test-database";
import { e2eDatabaseUrl } from "../test-env";

export default async function setup() {
  await resetDatabase(e2eDatabaseUrl);
  const pool = new Pool({ connectionString: e2eDatabaseUrl });
  await seedCatalog(drizzle(pool, { schema }));
  await pool.end();
}
