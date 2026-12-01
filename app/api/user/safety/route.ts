import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
} from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/safety
 * Lists users blocked by current user and reports filed by current user.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const [blocks, reports] = await Promise.all([
      db.prepare(`
        SELECT b.*, u.full_name as blocked_name, u.account_type as blocked_role
        FROM user_blocks b
        JOIN user_profiles u ON b.blocked_id = u.id
        WHERE b.blocker_id = ?
        ORDER BY b.created_at DESC
      `).all(auth.session.userId),
      db.prepare(`
        SELECT * FROM safety_reports WHERE reporter_id = ? ORDER BY created_at DESC
      `).all(auth.session.userId),
    ]);

    return NextResponse.json({ success: true, blocks, reports });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("blocks", "Safety & blocking");
    console.error("GET /api/user/safety error:", err);
    return NextResponse.json({ success: false, error: "Failed to load safety settings." }, { status: 500 });
  }
}

/**
 * POST /api/user/safety
 * Supports:
 * - { action: "report", targetType, targetId, category, reason, evidence }
 * - { action: "block", blockedUserId, reason }
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { action } = body;
    const db = getDb();

    if (action === "block") {
      const { blockedUserId, reason = "" } = body;
      if (!blockedUserId || blockedUserId === auth.session.userId) {
        return NextResponse.json({ success: false, error: "Valid blockedUserId required." }, { status: 400 });
      }
      try {
        await db.prepare(`
          INSERT INTO user_blocks (id, blocker_id, blocked_id, reason, created_at)
          VALUES (?, ?, ?, ?, NOW())
          ON CONFLICT (blocker_id, blocked_id) DO NOTHING
        `).run(crypto.randomUUID(), auth.session.userId, blockedUserId, String(reason).trim());

        return NextResponse.json({ success: true, blocked: true, message: "User blocked." }, { status: 201 });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("User blocking");
        throw err;
      }
    }

    if (action === "report") {
      const { targetType, targetId, category = "inappropriate", reason, evidence = [] } = body;
      const allowedTypes = new Set(["user", "company", "opportunity", "message", "portfolio", "review", "payment_request"]);
      if (!allowedTypes.has(targetType) || !targetId || !reason || String(reason).trim().length < 5) {
        return NextResponse.json({ success: false, error: "Valid targetType, targetId, and reason are required." }, { status: 400 });
      }
      try {
        const id = crypto.randomUUID();
        await db.prepare(`
          INSERT INTO safety_reports (
            id, reporter_id, target_type, target_id, category, reason, evidence, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, 'pending', NOW(), NOW())
        `).run(
          id,
          auth.session.userId,
          targetType,
          String(targetId),
          String(category),
          String(reason).trim(),
          JSON.stringify(Array.isArray(evidence) ? evidence : [])
        );

        return NextResponse.json({ success: true, reportId: id, message: "Report submitted to Trust & Safety team." }, { status: 201 });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Safety reporting");
        throw err;
      }
    }

    return NextResponse.json({ success: false, error: "Invalid safety action." }, { status: 400 });
  } catch (error) {
    console.error("POST /api/user/safety error:", error);
    return NextResponse.json({ success: false, error: "Failed to process safety action." }, { status: 500 });
  }
}

/**
 * DELETE /api/user/safety?blockedUserId=<uuid>
 * Unblocks a previously blocked user.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const blockedUserId = new URL(req.url).searchParams.get("blockedUserId");
  if (!blockedUserId) {
    return NextResponse.json({ success: false, error: "blockedUserId is required." }, { status: 400 });
  }

  const db = getDb();
  try {
    await db
      .prepare("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?")
      .run(auth.session.userId, blockedUserId);
    return NextResponse.json({ success: true, unblocked: true });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("User blocking");
    console.error("DELETE /api/user/safety error:", err);
    return NextResponse.json({ success: false, error: "Failed to unblock user." }, { status: 500 });
  }
}
