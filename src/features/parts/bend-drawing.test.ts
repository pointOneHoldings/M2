import { expect, test } from "vitest";
import type { CadBend } from "@/contracts/cad";
import { placeLabels } from "./bend-drawing";

const bendAt = (y: number, length: number): CadBend => ({
  angleDeg: 90,
  direction: "up",
  insideRadiusIn: null,
  lengthIn: length,
  line: [
    [0, y],
    [length, y],
  ],
});

test("bend numbers sit in the middle when there's room", () => {
  expect(placeLabels([bendAt(0, 12), bendAt(6, 12)], 0.4)).toEqual([
    { number: 1, x: 6, y: 0, radius: 0.4 },
    { number: 2, x: 6, y: 6, radius: 0.4 },
  ]);
});

test("bend numbers on a long, narrow channel don't cover each other", () => {
  const backwards = { ...bendAt(1.5, 48), line: bendAt(1.5, 48).line!.toReversed() };
  const [a, b] = placeLabels([bendAt(0, 48), backwards as CadBend], 1.68);
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius);
  expect(a.radius).toBe(1.68);
});
