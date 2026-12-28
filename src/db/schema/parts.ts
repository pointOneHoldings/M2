/** Uploaded files and the parts made from them. */
import { index, integer, pgEnum, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { CadErrorCode, PartAnalysis } from "@/contracts/cad";
import type { PartConfiguration } from "@/contracts/configuration";
import { user } from "./auth";
import { createdAt, id, json, time, updatedAt } from "./columns";

export const filePurpose = pgEnum("file_purpose", ["cad", "preview_glb", "preview_svg"]);
export const cadFormat = pgEnum("cad_format", ["dxf", "step"]);
export const partStatus = pgEnum("part_status", ["uploading", "analyzing", "ready", "failed"]);

export const files = pgTable(
  "files",
  {
    id: id(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    purpose: filePurpose("purpose").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    /** As the customer named it. Show it, but never use it as a path. */
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    /** Null until the upload is confirmed. */
    sizeBytes: integer("size_bytes"),
    uploadedAt: time("uploaded_at"),
    createdAt: createdAt(),
  },
  (t) => [index("files_owner_idx").on(t.ownerId)],
);

export type PartError = { code: CadErrorCode; message: string; retryable: boolean };

export const parts = pgTable(
  "parts",
  {
    id: id(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    status: partStatus("status").notNull().default("uploading"),
    format: cadFormat("format").notNull(),
    sourceFileId: uuid("source_file_id")
      .notNull()
      .references(() => files.id),
    glbFileId: uuid("glb_file_id").references(() => files.id),
    svgFileId: uuid("svg_file_id").references(() => files.id),
    /** Set when the customer corrects the units. Changing it means analyzing again. */
    unitsOverride: text("units_override", { enum: ["in", "mm"] }),
    analysis: json<PartAnalysis>("analysis"),
    readerVersion: text("reader_version"),
    error: json<PartError>("error"),
    /** When the current or latest analysis began. Only that analysis may save its result. */
    analysisStartedAt: time("analysis_started_at"),
    /** When the measurements were saved. */
    analyzedAt: time("analyzed_at"),
    /** The customer's latest choices, kept so they can come back. Quotes hold their own copy. */
    configuration: json<PartConfiguration>("configuration"),
    /** Hidden from the parts library. Orders may still point at it. */
    archivedAt: time("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("parts_owner_idx").on(t.ownerId, t.createdAt)],
);
