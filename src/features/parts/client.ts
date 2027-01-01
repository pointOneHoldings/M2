/** Browser calls to the parts routes. */
import type { LengthUnit } from "@/contracts/cad";
import type { UploadTarget } from "@/server/storage/types";
import type { PartView } from "./part";

/** An error whose message can be shown as it is. */
export class CustomerError extends Error {}

export const messageOf = (error: unknown) =>
  error instanceof CustomerError
    ? error.message
    : "We couldn't reach the store. Check your connection and try again.";

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => null);
  if (response.ok && body !== null) return body as T;
  if (response.status === 404)
    throw new CustomerError("We can't find this part. Reload the page and try again.");
  throw new CustomerError(body?.error ?? "Something went wrong on our side. Please try again.");
}

export const postJson = <T>(url: string, body: object, signal?: AbortSignal) =>
  requestJson<T>(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

export const fetchPart = (partId: string) => requestJson<PartView>(`/api/parts/${partId}`);

export const requestAnalysis = (partId: string, units?: LengthUnit) =>
  postJson<PartView>(`/api/parts/${partId}/analyze`, { units });

/** XMLHttpRequest, because fetch can't report how much has been sent. */
export function putFile(target: UploadTarget, file: File, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", target.url);
    for (const [name, value] of Object.entries(target.headers))
      request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new CustomerError("The upload didn't go through. Please try again."));
    };
    request.onerror = () => reject(new Error("Network error"));
    request.send(file);
  });
}
