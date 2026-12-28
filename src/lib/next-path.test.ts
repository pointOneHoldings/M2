import { expect, test } from "vitest";
import { safeNextPath } from "./next-path";

test("keeps paths on this site", () => {
  expect(safeNextPath("/cart?step=2#pay")).toBe("/cart?step=2#pay");
});

test.each([
  undefined,
  "",
  "cart",
  "https://evil.example",
  "//evil.example",
  "/\\evil.example",
  "/\t/evil.example",
  "/.//evil.example",
  "javascript:alert(1)",
])("rejects %j", (value) => {
  expect(safeNextPath(value)).toBe("/account");
});
