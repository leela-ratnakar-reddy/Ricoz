import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/admin/auth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, safeJsonParse, writeUserAuditLog } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/marketplace/verifications
 * Lists all Talent and Company verification requests + unverified account queues.
 */
export async function GET(req: NextRequest) {
  const auth = await requirePermission("users.view", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const requests = (await db.prepare(`
      SELECT vr.*, u.full_name, u.email, u.is_verified, u.status as account_status,
             cp.company_name, cp.website_url
      FROM verification_requests vr
      JOIN user_profiles u ON vr.user_id = u.id
      LEFT JOIN company_profiles cp ON cp.user_id = u.id
      ORDER BY CASE WHEN vr.status = 'pending' THEN 0 ELSE 1 END, vr.created_at DESC
      LIMIT 100
    `).all()) as any[];

    return NextResponse.json({ success: true, requests });
  } catch (err) {
    if (isMissingSchemaError(err)) {
      return NextResponse.json({ success: true, requests: [], pendingMigration: true });
    }
    console.error("GET /api/admin/marketplace/verifications error:", err);
    return NextResponse.json({ success: false, error: "Failed to load verification requests." }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/marketplace/verifications
 * Admin reviews a verification request: approve, reject, or request additional information.
 * Updates verification badges ONLY upon explicit admin approval.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requirePermission("users.manage", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { requestId, decision, notes = "" } = await req.json();
    if (!requestId || !["approved", "rejected", "more_info_requested"].includes(decision)) {
      return NextResponse.json(
        { success: false, error: "requestId and valid decision (approved | rejected | more_info_requested) are required." },
        { status: 400 }
      );
    }

    const db = getDb();
    try {
      const vr = (await db.prepare("SELECT * FROM verification_requests WHERE id = ?").get(requestId)) as any;
      if (!vr) {
        return NextResponse.json({ success: false, error: "Verification request not found." }, { status: 404 });
      }

      const history = safeJsonParse<any[]>(vr.history, []);
      history.push({
        status: decision,
        actorId: auth.user.id,
        actorName: auth.user.fullName,
        note: String(notes).trim(),
        timestamp: new Date().toISOString(),
      });

      await db.prepare(`
        UPDATE verification_requests
        SET status = ?, reviewer_admin_id = ?, reviewer_notes = ?, history = ?::jsonb, updated_at = NOW()
        WHERE id = ?
      `).run(decision, auth.user.id, String(notes).trim(), JSON.stringify(history), requestId);

      // Issue badge / business verification strictly on approval
      if (decision === "approved") {
        await db.prepare("UPDATE user_profiles SET is_verified = TRUE, updated_at = NOW() WHERE id = ?").run(vr.user_id);
        if (vr.account_type === "company") {
          try {
            await db.prepare(`
              UPDATE company_profiles SET verification_status = 'verified', verified_at = NOW(), updated_at = NOW()
              WHERE user_id = ?
            `).run(vr.user_id);
          } catch {}
        }
      } else if (decision === "rejected" && vr.account_type === "company") {
        try {
          await db.prepare("UPDATE company_profiles SET verification_status = 'rejected', updated_at = NOW() WHERE user_id = ?").run(vr.user_id);
        } catch {}
      }

      await writeUserAuditLog({
        actorId: auth.user.id,
        actorName: auth.user.fullName,
        actorRole: auth.user.role,
        action: `verification.${decision}`,
        entityType: "verification_request",
        entityId: requestId,
        summary: `Admin ${auth.user.fullName} marked verification request (${vr.category}) for user ${vr.user_id} as ${decision}.`,
      });

      await dispatchNotification({
        userId: vr.user_id,
        title: `Verification ${decision === "approved" ? "Approved" : decision === "rejected" ? "Declined" : "Requires Additional Info"}`,
        message: `Your ${vr.category.replace("_", " ")} verification request was reviewed: ${decision.replace(/_/g, " ")}.${notes ? ` Notes: ${notes}` : ""}`,
        type: "verification",
        link: vr.account_type === "company" ? "/dashboard/company/profile" : "/dashboard/designer/profile",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, decision, message: `Verification request marked as ${decision}.` });
    } catch (err) {
      if (isMissingSchemaError(err)) {
        return NextResponse.json({ success: false, pendingMigration: true, error: "Verification table pending migration." }, { status: 503 });
      }
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/admin/marketplace/verifications error:", error);
    return NextResponse.json({ success: false, error: "Failed to update verification request." }, { status: 500 });
  }
}
