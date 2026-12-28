import "./load-env";
import { db } from "../src/db";
import { seedCatalog } from "../src/db/seed";

const created = await seedCatalog(db());
await db().$client.end();
console.log(
  created
    ? "Added the starter catalog. Its rates are made up: replace them before selling anything."
    : "The catalog already has rates, so nothing was changed.",
);
