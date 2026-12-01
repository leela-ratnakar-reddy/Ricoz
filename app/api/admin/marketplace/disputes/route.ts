import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/admin/auth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, safeJsonParse, writeUserAuditLog } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/marketplace/disputes
 * Lists all marketplace disputes across projects for authorized support/ops admins.
 */
export async function GET(req: NextRequest) {
  const auth = await requirePermission("support.view", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const disputes = (await db.prepare(`
      SELECT d.*, p.title as project_title, ou.full_name as opened_by_name, ru.full_name as respondent_name
      FROM marketplace_disputes d
      JOIN marketplace_projects p ON d.marketplace_project_id = p.id
      JOIN user_profiles ou ON d.opened_by = ou.id
      JOIN user_profiles ru ON d.respondent_id = ru.id
      ORDER BY CASE WHEN d.status IN ('open', 'escalated', 'under_review') THEN 0 ELSE 1 END, d.updated_at DESC
      LIMIT 100
    `).all()) as any[];

    return NextResponse.json({ success: true, disputes });
  } catch (err) {
    if (isMissingSchemaError(err)) {
      return NextResponse.json({ success: true, disputes: [], pendingMigration: true });
    }
    console.error("GET /api/admin/marketplace/disputes error:", err);
    return NextResponse.json({ success: false, error: "Failed to load disputes." }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/marketplace/disputes
 * Allows authorized admins to transition dispute status and record resolution decisions.
 * Never triggers automated payment reversals without verified provider authorization.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requirePermission("support.edit", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { disputeId, status, resolutionNotes = "", outcome = "" } = await req.json();
    const allowed = new Set(["open", "under_review", "awaiting_response", "escalated", "resolved", "closed"]);
    if (!disputeId || !allowed.has(status)) {
      return NextResponse.json({ success: false, error: "Valid disputeId and status are required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const d = (await db.prepare("SELECT * FROM marketplace_disputes WHERE id = ?").get(disputeId)) as any;
      if (!d) {
        return NextResponse.json({ success: false, error: "Dispute not found." }, { status: 404 });
      }

      const history = safeJsonParse<any[]>(d.status_history, []);
      history.push({
        status,
        actorId: auth.user.id,
        actorName: auth.user.fullName,
        note: resolutionNotes ? String(resolutionNotes).trim() : `Status changed to ${status}`,
        timestamp: new Date().toISOString(),
      });

      await db.prepare(`
        UPDATE marketplace_disputes
        SET status = ?,
            assigned_admin_id = ?,
            resolution_notes = COALESCE(NULLIF(?, ''), resolution_notes),
            outcome = COALESCE(NULLIF(?, ''), outcome),
            status_history = ?::jsonb,
            updated_at = NOW()
        WHERE id = ?
      `).run(
        status,
        auth.user.id,
        String(resolutionNotes).trim(),
        String(outcome).trim(),
        JSON.stringify(history),
        disputeId
      );

      if (status === "resolved" || status === "closed") {
        await db.prepare(`
          UPDATE marketplace_projects SET status = 'under_review', updated_at = NOW()
          WHERE id = ? AND status = 'disputed'
        `).run(d.marketplace_project_id);
      }

      await writeUserAuditLog({
        actorId: auth.user.id,
        actorName: auth.user.fullName,
        actorRole: auth.user.role,
        action: `dispute.${status}`,
        entityType: "marketplace_dispute",
        entityId: disputeId,
        summary: `Admin ${auth.user.fullName} updated dispute ${d.dispute_ref} to ${status}.`,
      });

      for (const uid of [d.opened_by, d.respondent_id]) {
        await dispatchNotification({
          userId: uid,
          title: `Dispute ${d.dispute_ref}: ${status.replace("_", " ").toUpperCase()}`,
          message: `Administrator updated dispute ${d.dispute_ref} to ${status.replace("_", " ")}.${outcome ? ` Outcome: ${outcome}` : ""}`,
          type: "dispute",
          sendEmail: true,
        });
      }

      return NextResponse.json({ success: true, status, message: `Dispute ${d.dispute_ref} updated.` });
    } catch (err) {
      if (isMissingSchemaError(err)) {
        return NextResponse.json({ success: false, pendingMigration: true, error: "Disputes table pending migration." }, { status: 503 });
      }
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/admin/marketplace/disputes error:", error);
    return NextResponse.json({ success: false, error: "Failed to update dispute." }, { status: 500 });
  }
}
