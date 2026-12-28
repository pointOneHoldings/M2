import { expect, test } from "vitest";
import { cadResponseSchema, type PartAnalysis } from "@/contracts/cad";
import type { OptionStock, PartOptions } from "@/contracts/pricing";
import bentStep from "../../../contracts/cad-reader/examples/response.bent-step.json";
import flat from "../../../contracts/cad-reader/examples/response.flat-dxf.json";
import { initialChoices, stockForMaterial, toConfiguration } from "./choices";

function analysisOf(sample: unknown): PartAnalysis {
  const response = cadResponseSchema.parse(sample);
  if (response.status !== "ok") throw new Error("Not a measured sample");
  return response.analysis;
}

const flatPart = analysisOf(flat);
const bentPart = analysisOf(bentStep);
const bentDrawing: PartAnalysis = {
  ...bentPart,
  bends: [
    { angleDeg: null, insideRadiusIn: null, lengthIn: 4, direction: null },
    { angleDeg: null, insideRadiusIn: null, lengthIn: 4, direction: "up" },
  ],
};

const stock = (id: string, label: string, blocked = false): OptionStock => ({
  id,
  label,
  process: "sheet",
  thicknessIn: 0.25,
  issue: blocked ? { code: "too_large", message: "Too large.", resolution: "fix" } : null,
});
const material = (id: string, ...sheets: OptionStock[]) => ({
  id,
  category: "Steel",
  name: id,
  grade: "",
  description: "",
  stock: sheets,
});
const service = (id: string, extra = {}) => ({
  id,
  kind: "finish" as const,
  name: id,
  description: "",
  options: [],
  preselected: false,
  issue: null,
  ...extra,
});

const options: PartOptions = {
  process: "sheet",
  blocked: [],
  materials: [
    material("a", stock("a-thin", "thin"), stock("a-thick", "thick", true)),
    material("b", stock("b-thin", "thin"), stock("b-mid", "mid")),
  ],
  services: [
    service("deburring", { preselected: true }),
    service("coat", { options: [{ id: "black", name: "Black" }] }),
  ],
};

test("a new part starts with the preselected services and no material", () => {
  expect(initialChoices(flatPart, options, null)).toEqual({
    materialId: null,
    stockId: null,
    bends: [],
    services: [{ serviceId: "deburring", optionId: null }],
  });
});

test("saved choices come back, without anything that is no longer offered", () => {
  const saved = (sheetStockId: string) => ({
    process: "sheet" as const,
    sheetStockId,
    bends: null,
    services: [
      { serviceId: "coat", optionId: "black" },
      { serviceId: "coat", optionId: "gone" },
      { serviceId: "gone", optionId: null },
    ],
  });
  const kept = initialChoices(flatPart, options, saved("b-mid"));
  expect(kept).toMatchObject({ materialId: "b", stockId: "b-mid" });
  expect(kept.services).toEqual([{ serviceId: "coat", optionId: "black" }]);
  expect(initialChoices(flatPart, options, saved("a-thick")).stockId).toBeNull();
  expect(initialChoices(flatPart, options, saved("gone")).materialId).toBeNull();
});

test("switching material keeps the thickness, or takes the only one that works", () => {
  const [a, b] = options.materials;
  expect(stockForMaterial(a, null)?.id).toBe("a-thin");
  expect(stockForMaterial(b, null)).toBeNull();
  expect(stockForMaterial(b, a.stock[0])?.id).toBe("b-thin");
});

test("bends are sent only when the customer had to choose them, and only once complete", () => {
  const choices = { ...initialChoices(bentPart, options, null), stockId: "a-thin" };
  expect(toConfiguration(choices, bentPart, "sheet")).toMatchObject({ bends: null });

  const drawing = { ...initialChoices(bentDrawing, options, null), stockId: "a-thin" };
  expect(drawing.bends[1]).toEqual({ angleDeg: null, direction: "up" });
  expect(toConfiguration(drawing, bentDrawing, "sheet")).toMatchObject({ bends: null });
  const bends = drawing.bends.map(() => ({ angleDeg: 90, direction: "down" as const }));
  const complete = toConfiguration({ ...drawing, bends }, bentDrawing, "sheet");
  expect(complete).toMatchObject({ bends });
  // Coming back to the part keeps them.
  expect(initialChoices(bentDrawing, options, complete).bends).toEqual(bends);
});

test("a part nobody can price instantly keeps the material the customer named", () => {
  const issue = {
    code: "unsupported_part" as const,
    message: "Too large",
    resolution: "custom_quote" as const,
  };
  const blocked = {
    ...options,
    materials: options.materials.map((material) => ({
      ...material,
      stock: material.stock.map((stock) => ({ ...stock, issue })),
    })),
  };
  const { id } = blocked.materials[0].stock[0];
  const saved = { process: "sheet" as const, sheetStockId: id, bends: null, services: [] };
  expect(initialChoices(flatPart, blocked, saved).stockId).toBeNull();
  expect(initialChoices(flatPart, { ...blocked, blocked: [issue] }, saved).stockId).toBe(id);
});
