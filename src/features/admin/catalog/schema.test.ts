import { expect, test } from "vitest";
import { serviceSchema, slug, tubeSchema } from "./schema";

test("tube sizes are put in the order the CAD reader uses", () => {
  const tube = { profile: "rect", widthIn: "1", heightIn: "2", wallIn: "0.12", label: "2 × 1" };
  expect(tubeSchema.parse(tube)).toMatchObject({ widthIn: 2, heightIn: 1 });
  expect(tubeSchema.parse({ ...tube, profile: "round", heightIn: "" })).toMatchObject({
    widthIn: 1,
    heightIn: 1,
  });
  expect(tubeSchema.safeParse({ ...tube, heightIn: "" }).success).toBe(false);
  expect(tubeSchema.safeParse({ ...tube, wallIn: "0.5" }).success).toBe(false);
});

test("a choice keeps its id when it's renamed, and names can't repeat", () => {
  const service = (...options: { id: string; name: string; hex: string }[]) =>
    serviceSchema.safeParse({
      kind: "finish",
      name: "Paint",
      description: "",
      partKinds: ["flat"],
      options,
      sortOrder: "0",
    });
  const parsed = service(
    { id: "red", name: "Signal red", hex: "#ff0000" },
    { id: "", name: "Sky Blue", hex: "" },
  );
  expect(parsed.data?.options).toEqual([
    { id: "red", name: "Signal red", hex: "#ff0000" },
    { id: "sky-blue", name: "Sky Blue" },
  ]);
  const red = { id: "", name: "Red", hex: "" };
  expect(service(red, red).success).toBe(false);
  expect(service({ id: "red", name: "Signal red", hex: "" }, red).success).toBe(false);
});

test("ids are readable", () => {
  expect(slug("Mild steel A36")).toBe("mild-steel-a36");
  expect(slug(" 5052-H32 (Aluminum)! ")).toBe("5052-h32-aluminum");
});
