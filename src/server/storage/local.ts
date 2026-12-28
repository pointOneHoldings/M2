/** Files on disk, for development and tests. `/api/storage` serves the signed URLs. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createWriteStream } from "node:fs";
import { link, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { DOWNLOAD_URL_SECONDS, UPLOAD_URL_SECONDS, type Storage } from "./types";

type Grant =
  | { op: "put"; key: string; expires: number; maxBytes: number }
  | { op: "get"; key: string; expires: number };

export class FileTooLargeError extends Error {}
export class FileExistsError extends Error {}

export class LocalStorage implements Storage {
  constructor(private options: { dir: string; appUrl: string; secret: string }) {}

  async signUpload({ key, contentType, maxBytes }: Parameters<Storage["signUpload"]>[0]) {
    const url = this.url({ op: "put", key, maxBytes, expires: expiry(UPLOAD_URL_SECONDS) });
    return { url, headers: { "content-type": contentType } };
  }

  async signDownload({ key }: { key: string }) {
    return this.url({ op: "get", key, expires: expiry(DOWNLOAD_URL_SECONDS) });
  }

  async head(key: string) {
    const info = await stat(this.path(key)).catch(ignoreMissing);
    return info ? { sizeBytes: info.size } : null;
  }

  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }

  path(key: string) {
    const root = path.resolve(/* turbopackIgnore: true */ this.options.dir);
    const file = path.resolve(root, key);
    if (!file.startsWith(root + path.sep)) throw new Error("Storage key leaves its folder");
    return file;
  }

  async write(key: string, body: ReadableStream, maxBytes: number) {
    const file = this.path(key);
    const partial = `${file}.${crypto.randomUUID()}.partial`;
    await mkdir(path.dirname(file), { recursive: true });
    let size = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > maxBytes) done(new FileTooLargeError());
        else done(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body), limit, createWriteStream(partial));
      // link, unlike rename, fails if the file already exists.
      await link(partial, file).catch((error: NodeJS.ErrnoException) => {
        throw error.code === "EEXIST" ? new FileExistsError() : error;
      });
    } finally {
      await rm(partial, { force: true });
    }
  }

  /** The grant inside a signed URL, or null if it was changed, has expired or is for another use. */
  verify<Op extends Grant["op"]>(op: Op, token: string | null) {
    const [payload, signature] = token?.split(".") ?? [];
    if (!payload || !signature) return null;
    const expected = Buffer.from(this.sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString()) as Grant;
    if (grant.op !== op || grant.expires < Date.now()) return null;
    return grant as Extract<Grant, { op: Op }>;
  }

  private url(grant: Grant) {
    const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
    return `${this.options.appUrl}/api/storage?token=${payload}.${this.sign(payload)}`;
  }

  private sign(payload: string) {
    return createHmac("sha256", `storage:${this.options.secret}`)
      .update(payload)
      .digest("base64url");
  }
}

const expiry = (seconds: number) => Date.now() + seconds * 1000;

function ignoreMissing(error: NodeJS.ErrnoException) {
  if (error.code === "ENOENT") return null;
  throw error;
}
