import crypto from "node:crypto";
import { getInsforgeAdminClient } from "@/lib/insforge";

export const ALLOWED_STORAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "application/zip",
  "text/plain",
  "text/markdown",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const MAX_STORAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export function sanitizeFileName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_{2,}/g, "_")
    .slice(0, 120);
}

export function validateUploadFile(mimeType: string, sizeBytes: number) {
  if (!ALLOWED_STORAGE_MIME_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: `Unsupported file type (${mimeType}). Permitted formats: JPG, PNG, WEBP, GIF, PDF, ZIP, TXT, MD, DOCX.`,
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_STORAGE_BYTES) {
    return {
      valid: false,
      error: `File size must be between 1 byte and ${MAX_STORAGE_BYTES / (1024 * 1024)} MB.`,
    };
  }
  return { valid: true };
}

export function buildSafeObjectKey(params: {
  userId: string;
  visibility: "public" | "private";
  entityType: string;
  fileName: string;
}): string {
  const safeName = sanitizeFileName(params.fileName || "attachment");
  const uuid = crypto.randomUUID();
  const safeEntity = params.entityType.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return `${params.visibility}/${params.userId}/${safeEntity}/${uuid}-${safeName}`;
}

export async function uploadBufferToInsforgeStorage(params: {
  bucket: string;
  objectKey: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ ok: boolean; url?: string; key?: string; error?: string }> {
  try {
    const client = getInsforgeAdminClient();
    const blob = new Blob([new Uint8Array(params.buffer)], { type: params.contentType });
    const { data, error } = await client.storage
      .from(params.bucket)
      .upload(params.objectKey, blob);

    if (error || !data) {
      return {
        ok: false,
        error:
          (error as any)?.message ||
          `Storage bucket "${params.bucket}" is not initialized yet in InsForge Storage.`,
      };
    }

    return {
      ok: true,
      url: data.url,
      key: data.key,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || "InsForge Storage upload failed.",
    };
  }
}
