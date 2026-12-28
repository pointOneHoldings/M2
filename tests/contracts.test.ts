import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cadRequestSchema, cadResponseSchema } from "@/contracts/cad";

const dir = "contracts/cad-reader/examples";

test.each(readdirSync(dir))("%s follows the contract", (file) => {
  const schema = file.startsWith("request") ? cadRequestSchema : cadResponseSchema;
  expect(() => schema.parse(JSON.parse(readFileSync(`${dir}/${file}`, "utf8")))).not.toThrow();
});
