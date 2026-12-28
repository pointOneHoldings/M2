/** Calls the Python CAD reader. The contract is in `contracts/cad-reader/README.md`. */
import "server-only";
import {
  CAD_CONTRACT_VERSION,
  cadResponseSchema,
  type CadErrorCode,
  type CadRequest,
  type CadResponse,
} from "@/contracts/cad";
import bentSample from "../../contracts/cad-reader/examples/response.bent-step.json";
import flatSample from "../../contracts/cad-reader/examples/response.flat-dxf.json";
import tubeSample from "../../contracts/cad-reader/examples/response.tube-step.json";
import unsupportedSample from "../../contracts/cad-reader/examples/response.unsupported-step.json";
import { env } from "./env";

const TIMEOUT_MS = 60_000;

/** Never throws: anything that goes wrong comes back as an error response. */
export async function readCadFile(
  input: Omit<CadRequest, "contractVersion">,
): Promise<CadResponse> {
  const { CAD_READER_URL, CAD_READER_SECRET } = env();
  if (!CAD_READER_URL) return sampleResponse(input.file);

  const request: CadRequest = { contractVersion: CAD_CONTRACT_VERSION, ...input };
  try {
    const response = await fetch(`${CAD_READER_URL.replace(/\/+$/, "")}/analyze`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${CAD_READER_SECRET}`,
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const parsed = cadResponseSchema.safeParse(await response.json());
    if (parsed.success && !lacksThickness(parsed.data, input.file.format))
      return forCustomer(parsed.data);
    console.error(
      "CAD reader broke the contract",
      input.requestId,
      parsed.error?.message ?? "no thickness for a STEP file",
    );
    // A bad answer to a good request will be the same next time. A 500 or 401 may not be.
    return failure("internal", !response.ok);
  } catch (error) {
    console.error("CAD reader call failed", input.requestId, error);
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    return failure(timedOut ? "timeout" : "internal");
  }
}

/** Only a DXF may leave the thickness to the customer. A STEP part could be sold too thin. */
function lacksThickness(response: CadResponse, format: CadRequest["file"]["format"]) {
  if (response.status !== "ok" || format !== "step") return false;
  const { kind, thicknessIn, warnings } = response.analysis;
  const sheet = kind === "flat" || kind === "bent";
  return sheet && thicknessIn === null && !warnings.some((w) => w.severity === "blocking");
}

/** The reader words the problems a file has. Its own problems are worded here. */
function forCustomer(response: CadResponse): CadResponse {
  if (response.status === "ok" || response.error.code.startsWith("file_")) return response;
  const { code, message, retryable } = response.error;
  console.error("CAD reader error", code, message);
  // A wrong secret, request or link is ours to fix, so the customer's file isn't written off.
  const ours = code === "unauthorized" || code === "invalid_request" || code === "download_failed";
  return failure(code, ours || retryable);
}

function failure(code: CadErrorCode, retryable = true): CadResponse {
  const what =
    code === "timeout"
      ? retryable // Perhaps only because we were busy, so the file isn't blamed.
        ? "Measuring is taking longer than usual."
        : "This file took too long to measure."
      : retryable
        ? "Our file reader isn't available right now."
        : "We couldn't measure this file.";
  return {
    contractVersion: CAD_CONTRACT_VERSION,
    readerVersion: "none",
    status: "error",
    error: {
      code,
      message: `${what} ${retryable ? "Please try again." : "You can ask us for a quote instead."}`,
      retryable,
    },
  };
}

/**
 * Without a reader, answers with a sample part so the rest of the store can be used. Put
 * "tube", "bent" or "unsupported" in a STEP file's name to pick one. No previews are stored.
 */
function sampleResponse({ name, format }: CadRequest["file"]): CadResponse {
  const lower = name.toLowerCase();
  const sample =
    format === "dxf"
      ? flatSample
      : lower.includes("tube")
        ? tubeSample
        : lower.includes("unsupported")
          ? unsupportedSample
          : bentSample;
  const response = cadResponseSchema.parse(sample);
  if (response.status === "ok") {
    response.readerVersion = "sample";
    response.analysis.previews = { ...response.analysis.previews, glb: false, svg: false };
  }
  return response;
}
