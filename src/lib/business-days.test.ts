import { expect, test } from "vitest";
import { addBusinessDays } from "./business-days";

const day = (from: string, days: number) =>
  addBusinessDays(new Date(from), days).toISOString().slice(0, 10);

test("skips weekends", () => {
  expect(day("2026-12-28T15:00:00Z", 5)).toBe("2027-01-04");
  expect(day("2027-01-02T15:00:00Z", 1)).toBe("2027-01-04");
});

test("a late-evening order counts for the day it was placed in the US", () => {
  // Friday 10 pm in New York is already Saturday in UTC.
  expect(day("2027-01-09T03:00:00Z", 1)).toBe("2027-01-11");
  expect(day("2027-01-08T03:00:00Z", 1)).toBe("2027-01-08");
});
