import { sql } from "drizzle-orm";
import { db } from "@/db";

/** Test files share a database. Call this before and after a file that adds its own data. */
export async function emptyDatabase() {
  const { rows } = await db().execute<{ name: string }>(
    sql`select quote_ident(tablename) as name from pg_tables where schemaname = 'public'`,
  );
  await db().execute(sql.raw(`truncate ${rows.map(({ name }) => name).join(", ")} cascade`));
}
