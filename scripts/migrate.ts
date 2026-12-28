import "./load-env";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "../src/db";

await migrate(db(), { migrationsFolder: "drizzle" });
await db().$client.end();
console.log("Database is up to date.");
