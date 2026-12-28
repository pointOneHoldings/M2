import { rm } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GET, PUT } from "@/app/api/storage/route";
import { db, files, user } from "@/db";
import { cadFormatOf, confirmPreview, confirmUpload, downloadUrl, startUpload } from "./files";
import { localStorage } from "./storage";

let ownerId: string;
beforeAll(async () => {
  [{ id: ownerId }] = await db()
    .insert(user)
    .values({ name: "Files", email: "files@example.com" })
    .returning();
});
afterAll(() => rm(".data/test-files", { recursive: true, force: true }));

const put = (url: string, body: string) => PUT(new Request(url, { method: "PUT", body }));

test("a file goes from upload to download, for its owner only", async () => {
  const { file, upload } = await startUpload({
    ownerId,
    name: "../../plate.dxf",
    extension: "dxf",
  });
  expect(file.storageKey).not.toContain("plate");
  expect(await confirmUpload({ fileId: file.id, ownerId })).toBeNull();

  expect((await put(upload.url, "0\nEOF\n")).status).toBe(201);
  expect(await confirmUpload({ fileId: file.id, ownerId: "someone-else" })).toBeNull();
  const confirmed = await confirmUpload({ fileId: file.id, ownerId });
  expect(confirmed?.sizeBytes).toBe(6);

  const response = await GET(new Request(await downloadUrl(file)));
  expect(await response.text()).toBe("0\nEOF\n");
  expect(response.headers.get("content-security-policy")).toContain("sandbox");
});

test("an uploaded file can't be replaced, even at the same moment", async () => {
  const { upload } = await startUpload({ ownerId, name: "a.dxf", extension: "dxf" });
  const statuses = await Promise.all([put(upload.url, "one"), put(upload.url, "two")]);
  expect(statuses.map((r) => r.status).sort()).toEqual([201, 409]);
});

test("a preview is confirmed even if its owner changed, but a customer's file isn't", async () => {
  const preview = await startUpload({ ownerId, name: "a.glb", extension: "glb" });
  const cad = await startUpload({ ownerId, name: "a.dxf", extension: "dxf" });
  await put(preview.upload.url, "glb");
  await put(cad.upload.url, "dxf");
  expect((await confirmPreview(preview.file.id))?.sizeBytes).toBe(3);
  expect(await confirmPreview(cad.file.id)).toBeNull();
});

test("an upload over the limit is refused and leaves nothing behind", async () => {
  const storage = localStorage()!;
  const { url } = await storage.signUpload({ key: "cad/big.dxf", contentType: "x/y", maxBytes: 3 });
  expect((await put(url, "four")).status).toBe(413);
  expect(await storage.head("cad/big.dxf")).toBeNull();
});

test("signed links can't be changed or used for something else", async () => {
  const { file, upload } = await startUpload({ ownerId, name: "a.step", extension: "step" });
  const asDownload = await GET(new Request(upload.url));
  expect(asDownload.status).toBe(403);
  expect((await put(await downloadUrl(file), "x")).status).toBe(403);
  expect((await put(upload.url.replace(/.$/, "_"), "x")).status).toBe(403);
  expect((await put("http://localhost:3000/api/storage", "x")).status).toBe(403);
});

test("storage keys stay in their folder", () => {
  expect(() => localStorage()!.path("../secrets")).toThrow();
});

test("recognizes the files we accept", () => {
  expect(["a.DXF", "a.b.stp", "a.step"].map(cadFormatOf)).toEqual(["dxf", "step", "step"]);
  for (const name of ["a.stl", "dxf", "a.constructor", ""]) expect(cadFormatOf(name)).toBeNull();
});

test("a customer who has files can't be deleted", async () => {
  await expect(db().delete(user).where(eq(user.id, ownerId))).rejects.toThrow();
  expect(
    (await db().select().from(files).where(eq(files.ownerId, ownerId))).length,
  ).toBeGreaterThan(0);
});
