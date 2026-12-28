/** Writes the JSON Schemas for the CAD reader. `--check` fails if they are stale. */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { cadRequestSchema, cadResponseSchema } from "../src/contracts/cad";

const dir = path.join(import.meta.dirname, "../contracts/cad-reader");
const check = process.argv.includes("--check");

for (const [name, schema] of [
  ["request", cadRequestSchema],
  ["response", cadResponseSchema],
] as const) {
  const file = path.join(dir, `${name}.schema.json`);
  // "input" leaves unknown keys allowed, so a field can be added without breaking either side.
  const text = JSON.stringify(z.toJSONSchema(schema, { io: "input" }), null, 2) + "\n";
  if (!check) writeFileSync(file, text);
  else if (readFileSync(file, "utf8") !== text) {
    console.error(`${file} is stale. Run: pnpm contracts:generate`);
    process.exitCode = 1;
  }
}
