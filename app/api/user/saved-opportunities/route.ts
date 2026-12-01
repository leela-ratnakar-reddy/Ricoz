import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
} from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/saved-opportunities
 * Returns saved opportunities and pending invitations for Talent,
 * or sent invitations for Company.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    if (auth.session.accountType === "talent") {
      const savedRows = (await db.prepare(`
        SELECT s.id, s.project_id, s.created_at, p.title, p.company_name, p.budget_range, p.status
        FROM saved_opportunities s
        JOIN client_projects p ON s.project_id = p.id
        WHERE s.talent_user_id = ?
        ORDER BY s.created_at DESC
      `).all(auth.session.userId)) as any[];

      const invitations = (await db.prepare(`
        SELECT i.*, p.title as project_title, p.company_name, p.budget_range
        FROM opportunity_invitations i
        JOIN client_projects p ON i.project_id = p.id
        WHERE i.talent_user_id = ?
        ORDER BY i.created_at DESC
      `).all(auth.session.userId)) as any[];

      return NextResponse.json({
        success: true,
        savedOpportunities: savedRows,
        savedIds: savedRows.map((r) => r.project_id),
        invitations,
      });
    }

    const sentInvitations = (await db.prepare(`
      SELECT i.*, p.title as project_title, u.full_name as talent_name
      FROM opportunity_invitations i
      JOIN client_projects p ON i.project_id = p.id
      JOIN user_profiles u ON i.talent_user_id = u.id
      WHERE i.company_user_id = ?
      ORDER BY i.created_at DESC
    `).all(auth.session.userId)) as any[];

    return NextResponse.json({ success: true, invitations: sentInvitations, savedOpportunities: [], savedIds: [] });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("savedOpportunities", "Saved opportunities");
    console.error("GET /api/user/saved-opportunities error:", err);
    return NextResponse.json({ success: false, error: "Failed to load saved opportunities." }, { status: 500 });
  }
}

/**
 * POST /api/user/saved-opportunities
 * - Talent: toggle save opportunity `{ action: "toggle_save", projectId }`
 * - Company: invite talent `{ action: "invite", projectId, talentUserId, message }`
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { action = "toggle_save", projectId, talentUserId, message = "" } = body;
    const db = getDb();

    if (action === "invite") {
      if (auth.session.accountType !== "company") {
        return NextResponse.json({ success: false, error: "Only companies can send invitations." }, { status: 403 });
      }
      if (!projectId || !talentUserId) {
        return NextResponse.json({ success: false, error: "projectId and talentUserId are required." }, { status: 400 });
      }

      try {
        const proj = (await db
          .prepare("SELECT id, title, company_user_id FROM client_projects WHERE id = ?")
          .get(projectId)) as { id: string; title: string; company_user_id: string } | null;

        if (!proj || proj.company_user_id !== auth.session.userId) {
          return NextResponse.json({ success: false, error: "Unauthorized project reference." }, { status: 403 });
        }

        const existing = await db
          .prepare("SELECT id FROM opportunity_invitations WHERE project_id = ? AND talent_user_id = ?")
          .get(projectId, talentUserId);
        if (existing) {
          return NextResponse.json({ success: false, error: "Talent already invited to this opportunity." }, { status: 409 });
        }

        const id = crypto.randomUUID();
        await db.prepare(`
          INSERT INTO opportunity_invitations (id, project_id, company_user_id, talent_user_id, message, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'pending', NOW(), NOW())
        `).run(id, projectId, auth.session.userId, talentUserId, String(message).trim());

        await dispatchNotification({
          userId: talentUserId,
          title: "Opportunity Invitation Received",
          message: `${auth.session.fullName} invited you to apply for "${proj.title}".`,
          type: "opportunity",
          link: "/dashboard/designer/opportunities",
          sendEmail: true,
        });

        return NextResponse.json({ success: true, id, message: "Invitation sent." }, { status: 201 });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Opportunity invitations");
        throw err;
      }
    }

    // Default: toggle save opportunity (talent only)
    if (auth.session.accountType !== "talent") {
      return NextResponse.json({ success: false, error: "Only talent can save opportunities." }, { status: 403 });
    }
    if (!projectId) {
      return NextResponse.json({ success: false, error: "projectId is required." }, { status: 400 });
    }

    try {
      const existing = await db
        .prepare("SELECT id FROM saved_opportunities WHERE talent_user_id = ? AND project_id = ?")
        .get(auth.session.userId, projectId);

      if (existing) {
        await db
          .prepare("DELETE FROM saved_opportunities WHERE talent_user_id = ? AND project_id = ?")
          .run(auth.session.userId, projectId);
        return NextResponse.json({ success: true, saved: false });
      }

      await db.prepare(`
        INSERT INTO saved_opportunities (id, talent_user_id, project_id, created_at)
        VALUES (?, ?, ?, NOW())
      `).run(crypto.randomUUID(), auth.session.userId, projectId);

      return NextResponse.json({ success: true, saved: true }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Saved opportunities");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/saved-opportunities error:", error);
    return NextResponse.json({ success: false, error: "Failed to process saved opportunity action." }, { status: 500 });
  }
}
