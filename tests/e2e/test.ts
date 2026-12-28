import { randomInt } from "node:crypto";
import { test as base } from "@playwright/test";

/** Each test is its own visitor. From one address, together they'd pass the sign-in limit. */
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => {
    await provide({
      "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
    });
  },
});

export { expect, type Page } from "@playwright/test";
