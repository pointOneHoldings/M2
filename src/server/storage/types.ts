export type UploadTarget = { url: string; headers: Record<string, string> };

export type StoredObject = { sizeBytes: number };

/**
 * Private file storage. Files go straight between the browser (or the CAD reader) and storage
 * through short-lived signed URLs, because functions on Vercel take at most 4.5 MB.
 */
export interface Storage {
  /** A URL that accepts one PUT of up to `maxBytes`. A key can't be overwritten. */
  signUpload(input: { key: string; contentType: string; maxBytes: number }): Promise<UploadTarget>;
  signDownload(input: { key: string }): Promise<string>;
  /** Null when the file isn't there. */
  head(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
}

export const UPLOAD_URL_SECONDS = 15 * 60;
export const DOWNLOAD_URL_SECONDS = 15 * 60;
