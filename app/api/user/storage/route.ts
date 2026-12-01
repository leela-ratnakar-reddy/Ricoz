import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationWriteResponse,
  requireUserSession,
} from "@/lib/marketplace/dbHelper";
import {
  buildSafeObjectKey,
  uploadBufferToInsforgeStorage,
  validateUploadFile,
} from "@/lib/marketplace/storage";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/storage
 * Lists authorized uploaded files owned by user (never exposes private files of unrelated users).
 */
export async function GET(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const entityType = new URL(req.url).searchParams.get("entityType");
  const db = getDb();
  try {
    const rows = entityType
      ? ((await db
          .prepare("SELECT * FROM storage_files WHERE owner_id = ? AND entity_type = ? ORDER BY created_at DESC LIMIT 50")
          .all(auth.session.userId, entityType)) as any[])
      : ((await db
          .prepare("SELECT * FROM storage_files WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50")
          .all(auth.session.userId)) as any[]);

    return NextResponse.json({ success: true, files: rows });
  } catch (err) {
    if (isMissingSchemaError(err)) {
      return NextResponse.json({ success: true, files: [], pendingMigration: true });
    }
    return NextResponse.json({ success: false, error: "Failed to list files." }, { status: 500 });
  }
}

/**
 * POST /api/user/storage
 * Validates MIME type & size, generates safe path, uploads to InsForge Storage bucket,
 * and records metadata in `storage_files`. Private documents use private visibility.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const entityType = String(formData.get("entityType") || "general");
    const entityId = formData.get("entityId") ? String(formData.get("entityId")) : null;
    const requestedVisibility = String(formData.get("visibility") || "private") === "public" ? "public" : "private";

    if (!file) {
      return NextResponse.json({ success: false, error: "File is required." }, { status: 400 });
    }

    const validation = validateUploadFile(file.type || "application/octet-stream", file.size);
    if (!validation.valid) {
      return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
    }

    // Force confidential categories to always remain private
    const isConfidential = ["verification", "contract", "invoice", "dispute", "deliverable"].includes(entityType);
    const visibility: "public" | "private" = isConfidential ? "private" : requestedVisibility;
    const bucket = visibility === "public" ? "kraftyn-public" : "kraftyn-private";

    const objectKey = buildSafeObjectKey({
      userId: auth.session.userId,
      visibility,
      entityType,
      fileName: file.name,
    });

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploadRes = await uploadBufferToInsforgeStorage({
      bucket,
      objectKey,
      buffer,
      contentType: file.type,
    });

    if (!uploadRes.ok) {
      return NextResponse.json(
        {
          success: false,
          storageBucketMissing: true,
          error: uploadRes.error || "Storage bucket not configured in InsForge.",
        },
        { status: 503 }
      );
    }

    const db = getDb();
    const fileId = crypto.randomUUID();
    try {
      await db.prepare(`
        INSERT INTO storage_files (
          id, owner_id, bucket, object_key, file_url, file_name, mime_type, size_bytes,
          visibility, entity_type, entity_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
      `).run(
        fileId,
        auth.session.userId,
        bucket,
        uploadRes.key || objectKey,
        visibility === "public" ? uploadRes.url || null : null, // Never persist direct public URL for confidential private docs
        file.name.slice(0, 180),
        file.type,
        file.size,
        visibility,
        entityType,
        entityId
      );
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("File storage metadata");
      throw err;
    }

    return NextResponse.json(
      {
        success: true,
        file: {
          id: fileId,
          key: uploadRes.key || objectKey,
          url: visibility === "public" ? uploadRes.url : undefined,
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          visibility,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/user/storage error:", error);
    return NextResponse.json({ success: false, error: "File upload failed." }, { status: 500 });
  }
}
