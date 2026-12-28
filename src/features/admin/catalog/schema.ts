/** What the catalog forms accept. */
import { z } from "zod";
import { tubeProfileSchema } from "@/contracts/cad";
import { numberText } from "../numbers";

const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is missing`)
    .max(max, `${label} is longer than ${max} characters`);
const checkbox = z
  .literal("on")
  .nullish()
  .transform((value) => value === "on");
const position = numberText("Position in the list", { max: 1000, decimals: 0 });

/** `Mild steel, A36` becomes `mild-steel-a36`. */
export const slug = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const materialSchema = z.object({
  category: text("Category", 60),
  name: text("Name", 60),
  grade: text("Grade", 60),
  description: z.string().trim().max(300, "Keep the description under 300 characters"),
  densityLbPerCuIn: numberText("Density", { min: 0.001, max: 1, decimals: 5 }),
  sortOrder: position,
  active: checkbox,
});

const inches = (label: string, max: number) => numberText(label, { min: 0.001, max, decimals: 4 });

export const sheetSchema = z.object({
  thicknessIn: inches("Thickness", 6),
  label: text("Label", 60),
});

export const tubeSchema = z
  .object({
    profile: tubeProfileSchema,
    widthIn: inches("Width", 48),
    /** Left blank for round and square tube, whose sides are equal. */
    heightIn: z.string().trim(),
    wallIn: inches("Wall", 6),
    label: text("Label", 60),
  })
  .transform((tube, ctx) => {
    const parsed =
      tube.profile === "rect" ? inches("Height", 48).safeParse(tube.heightIn) : undefined;
    if (parsed && !parsed.success) {
      ctx.addIssue({ code: "custom", message: parsed.error.issues[0].message });
      return z.NEVER;
    }
    const height = parsed?.data ?? tube.widthIn;
    if (tube.wallIn * 2 >= Math.min(height, tube.widthIn)) {
      ctx.addIssue({ code: "custom", message: "The wall is too thick for this tube" });
      return z.NEVER;
    }
    return {
      ...tube,
      widthIn: Math.max(tube.widthIn, height),
      heightIn: Math.min(tube.widthIn, height),
    };
  });

export const stockEditSchema = z.object({ label: text("Label", 60), active: checkbox });

export const serviceSchema = z.object({
  kind: z.enum(["service", "finish"]),
  name: text("Name", 60),
  description: z.string().trim().max(300, "Keep the description under 300 characters"),
  partKinds: z.array(z.enum(["flat", "bent", "tube"])).min(1, "Choose at least one kind of part"),
  options: z
    .array(
      z.object({
        id: z.string().max(80),
        name: text("Option name", 60),
        hex: z
          .string()
          .trim()
          .regex(/^(#[0-9a-f]{6})?$/i, "Write colors like #1c1c1c, or leave them blank"),
      }),
    )
    .max(200)
    .transform((options, ctx) => {
      // Saved parts point at an option's id, so an option keeps the one it has.
      const used = new Set(options.map(({ id }) => id).filter(Boolean));
      return options.map(({ id, name, hex }) => {
        const own = id || slug(name);
        if (!own || (!id && used.has(own)))
          ctx.addIssue({ code: "custom", message: `There are two options called ${name}` });
        used.add(own);
        return { id: own, name, ...(hex && { hex }) };
      });
    }),
  preselected: checkbox,
  sortOrder: position,
  active: checkbox,
});
