import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

/** Drops the database, creates it again and runs the migrations. */
export async function resetDatabase(connectionString: string) {
  const url = new URL(connectionString);
  const name = url.pathname.slice(1);
  if (!/^\w*_(test|e2e)$/.test(name)) {
    throw new Error(`Refusing to wipe "${name}": its name must end in _test or _e2e`);
  }

  const admin = new Client({ connectionString: new URL("/postgres", url).href });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();

  const client = new Client({ connectionString });
  await client.connect();
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  await client.end();
}
