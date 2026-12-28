"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, materials, services, sheetStock, tubeStock } from "@/db";
import { requireAdmin } from "@/server/session";
import type { FormResult } from "../action-form";
import {
  materialSchema,
  serviceSchema,
  sheetSchema,
  slug,
  stockEditSchema,
  tubeSchema,
} from "./schema";

const firstError = (error: z.ZodError): FormResult => ({ error: error.issues[0].message });
const id = z.string().min(1).max(120);

/** Adds a material when `materialId` is null. */
export async function saveMaterial(materialId: string | null, form: FormData): Promise<FormResult> {
  await requireAdmin();
  const parsed = materialSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return firstError(parsed.error);
  if (materialId !== null) {
    await db()
      .update(materials)
      .set(parsed.data)
      .where(eq(materials.id, id.parse(materialId)));
    refresh();
    return { message: "Saved." };
  }
  const newId = slug(`${parsed.data.name} ${parsed.data.grade}`);
  if (!newId) return { error: "Use letters or numbers in the name" };
  const added = await db()
    .insert(materials)
    .values({ ...parsed.data, id: newId })
    .onConflictDoNothing()
    .returning();
  if (added.length === 0) return { error: "There is already a material with this name and grade" };
  redirect(`/admin/materials/${newId}`);
}

export async function addSheet(materialId: string, form: FormData): Promise<FormResult> {
  await requireAdmin();
  const parsed = sheetSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return firstError(parsed.error);
  const added = await db()
    .insert(sheetStock)
    .values({ ...parsed.data, materialId: id.parse(materialId) })
    .onConflictDoNothing()
    .returning();
  if (added.length === 0) return { error: "This thickness is already in the list" };
  refresh();
  return { message: "Added. Give it a rate to start selling it." };
}

export async function addTube(materialId: string, form: FormData): Promise<FormResult> {
  await requireAdmin();
  const parsed = tubeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return firstError(parsed.error);
  const added = await db()
    .insert(tubeStock)
    .values({ ...parsed.data, materialId: id.parse(materialId) })
    .onConflictDoNothing()
    .returning();
  if (added.length === 0) return { error: "This tube is already in the list" };
  refresh();
  return { message: "Added. Give it a rate to start selling it." };
}

/** Sizes never change, because quotes point at them. Add the right size and switch this off. */
export async function editStock(
  process: "sheet" | "tube",
  stockId: string,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const parsed = stockEditSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return firstError(parsed.error);
  const table = process === "sheet" ? sheetStock : tubeStock;
  await db()
    .update(table)
    .set(parsed.data)
    .where(eq(table.id, z.uuid().parse(stockId)));
  refresh();
  return { message: "Saved." };
}

/** Adds a service when `serviceId` is null. */
export async function saveService(serviceId: string | null, form: FormData): Promise<FormResult> {
  await requireAdmin();
  const ids = form.getAll("optionId");
  const hexes = form.getAll("optionHex");
  const parsed = serviceSchema.safeParse({
    ...Object.fromEntries(form),
    partKinds: form.getAll("partKinds"),
    options: form
      .getAll("optionName")
      .map((name, index) => ({ id: ids[index], name, hex: hexes[index] })),
  });
  if (!parsed.success) return firstError(parsed.error);
  if (serviceId !== null) {
    await db()
      .update(services)
      .set(parsed.data)
      .where(eq(services.id, id.parse(serviceId)));
    refresh();
    return { message: "Saved." };
  }
  const newId = slug(parsed.data.name);
  if (!newId) return { error: "Use letters or numbers in the name" };
  const added = await db()
    .insert(services)
    .values({ ...parsed.data, id: newId })
    .onConflictDoNothing()
    .returning();
  if (added.length === 0) return { error: "There is already a service with this name" };
  redirect(`/admin/services/${newId}`);
}
