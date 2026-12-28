/** Vercel Blob, in a store created with private access. */
import { BlobNotFoundError, del, head, issueSignedToken, presignUrl } from "@vercel/blob";
import { DOWNLOAD_URL_SECONDS, UPLOAD_URL_SECONDS, type Storage } from "./types";

const access = "private";

export class VercelBlobStorage implements Storage {
  async signUpload({ key, contentType, maxBytes }: Parameters<Storage["signUpload"]>[0]) {
    const validUntil = Date.now() + UPLOAD_URL_SECONDS * 1000;
    const token = await issueSignedToken({
      pathname: key,
      operations: ["put"],
      maximumSizeInBytes: maxBytes,
      validUntil,
    });
    const { presignedUrl } = await presignUrl(token, {
      operation: "put",
      pathname: key,
      access,
      maximumSizeInBytes: maxBytes,
      addRandomSuffix: false,
      allowOverwrite: false,
      validUntil,
    });
    // The same headers the SDK's own browser upload sends.
    const headers = { "x-vercel-blob-access": access, "x-content-type": contentType };
    return { url: presignedUrl, headers };
  }

  async signDownload({ key }: { key: string }) {
    const validUntil = Date.now() + DOWNLOAD_URL_SECONDS * 1000;
    const token = await issueSignedToken({ pathname: key, operations: ["get"], validUntil });
    const { presignedUrl } = await presignUrl(token, {
      operation: "get",
      pathname: key,
      access,
      validUntil,
    });
    return presignedUrl;
  }

  async head(key: string) {
    try {
      return { sizeBytes: (await head(key)).size };
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  }

  async delete(key: string) {
    await del(key);
  }
}
