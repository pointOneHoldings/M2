import { siteConfig } from "./site";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatCents = (cents: number) => dollars.format(cents / 100);

const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: siteConfig.timeZone,
});
export const formatDate = (value: Date) => date.format(value);

/** `4 × 2.5 × 0.25 in`, without a missing third side. */
export const formatSize = (sides: readonly number[]) =>
  `${sides
    .filter((side) => side > 0)
    .map((side) => Number(side.toFixed(3)))
    .join(" × ")} in`;

export const plural = (count: number, noun: string) =>
  `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
