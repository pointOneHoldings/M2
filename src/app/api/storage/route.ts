/** Stands in for Vercel Blob in development. Returns 404 when another driver is in use. */
import { createReadStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { localStorage } from "@/server/storage";
import { FileExistsError, FileTooLargeError } from "@/server/storage/local";

const contentTypes: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
};

const reply = (status: number, error: string) => Response.json({ error }, { status });

export async function PUT(request: Request) {
  const storage = localStorage();
  if (!storage) return reply(404, "Not found");
  const grant = storage.verify("put", new URL(request.url).searchParams.get("token"));
  if (!grant) return reply(403, "This link is not valid or has expired");
  if (!request.body) return reply(400, "The file is empty");
  try {
    await storage.write(grant.key, request.body as ReadableStream, grant.maxBytes);
    return new Response(null, { status: 201 });
  } catch (error) {
    if (error instanceof FileTooLargeError) return reply(413, "The file is too large");
    if (error instanceof FileExistsError) return reply(409, "This file was already uploaded");
    throw error;
  }
}

export async function GET(request: Request) {
  const storage = localStorage();
  if (!storage) return reply(404, "Not found");
  const grant = storage.verify("get", new URL(request.url).searchParams.get("token"));
  if (!grant) return reply(403, "This link is not valid or has expired");
  const info = await storage.head(grant.key);
  if (!info) return reply(404, "Not found");
  const body = Readable.toWeb(createReadStream(storage.path(grant.key)));
  return new Response(body as unknown as BodyInit, {
    headers: {
      "content-type": contentTypes[path.extname(grant.key)] ?? "application/octet-stream",
      "content-length": String(info.sizeBytes),
      "cache-control": "private, max-age=900",
      // Customer files must never run as a page on this site.
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
