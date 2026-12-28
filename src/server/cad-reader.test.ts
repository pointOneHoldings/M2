import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import flatSample from "../../contracts/cad-reader/examples/response.flat-dxf.json";
import { env } from "./env";
import { readCadFile } from "./cad-reader";

const target = { url: "https://files.example.com/x", headers: {} };
const input = {
  requestId: "test",
  file: { url: "https://files.example.com/a", name: "a.dxf", format: "dxf", sizeBytes: 1 },
  unitsOverride: null,
  previews: { glb: target, svg: target },
} as const;

let server: Server | undefined;
afterEach(() => {
  server?.close();
  Object.assign(env(), { CAD_READER_URL: undefined, CAD_READER_SECRET: undefined });
  vi.restoreAllMocks();
});

async function reader(status: number, body: unknown) {
  let authorization: string | undefined;
  server = createServer((request, response) => {
    authorization = request.headers.authorization;
    response.writeHead(status).end(typeof body === "string" ? body : JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  Object.assign(env(), { CAD_READER_URL: `http://127.0.0.1:${port}`, CAD_READER_SECRET: "s" });
  return () => authorization;
}

test("answers with samples when there is no reader", async () => {
  const flat = await readCadFile(input);
  expect(flat).toMatchObject({
    status: "ok",
    analysis: { kind: "flat", previews: { glb: false } },
  });
  const tube = await readCadFile({
    ...input,
    file: { ...input.file, format: "step", name: "Tube.step" },
  });
  expect(tube).toMatchObject({ status: "ok", analysis: { kind: "tube" } });
});

test("passes on the reader's answer", async () => {
  const authorization = await reader(200, flatSample);
  expect(await readCadFile(input)).toEqual(flatSample);
  expect(authorization()).toBe("Bearer s");
});

test.each([
  [
    "prices an unsupported part",
    false,
    200,
    { ...flatSample, analysis: { ...flatSample.analysis, kind: "unsupported" } },
  ],
  ["leaves things out", false, 200, { ...flatSample, analysis: { kind: "flat" } }],
  ["leaves out a STEP file's thickness", false, 200, flatSample, "step"],
  ["is overloaded", true, 503, { detail: "Service Unavailable" }],
  ["crashes", true, 502, "<html>Bad gateway</html>"],
])(
  "a reader that %s gives an error (try again: %s)",
  async (_name, retryable, status, body, format = "dxf") => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await reader(status, body);
    const file = { ...input.file, format: format as "dxf" | "step" };
    expect(await readCadFile({ ...input, file })).toMatchObject({
      status: "error",
      error: { code: "internal", retryable },
    });
  },
);

test("only problems with the file keep the reader's wording", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const error = (code: string, message: string, retryable: boolean) => ({
    contractVersion: 1,
    readerVersion: "1",
    status: "error",
    error: { code, message, retryable },
  });
  await reader(422, error("file_empty", "This file has no shapes in it.", false));
  expect(await readCadFile(input)).toMatchObject({
    error: { message: "This file has no shapes in it." },
  });
  server?.close();
  // The reader calls these final, but the customer can try again once we've fixed them.
  for (const code of ["unauthorized", "invalid_request", "download_failed"]) {
    await reader(401, error(code, "Internal detail", false));
    expect(await readCadFile(input)).toMatchObject({
      error: { code, retryable: true, message: expect.stringContaining("isn't available") },
    });
    server?.close();
  }
});
