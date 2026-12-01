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
 * GET /api/user/workspace
 * Lists all active & historical marketplace collaboration projects for the authenticated user.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const rows = (await db.prepare(`
      SELECT mp.*,
             cu.full_name as company_contact_name,
             cp.company_name,
             tu.full_name as talent_name,
             tp.headline as talent_headline,
             (SELECT COUNT(*)::int FROM project_milestones m WHERE m.marketplace_project_id = mp.id) as milestone_count,
             (SELECT COUNT(*)::int FROM project_milestones m WHERE m.marketplace_project_id = mp.id AND m.status = 'approved') as approved_milestones,
             (SELECT COUNT(*)::int FROM project_tasks t WHERE t.marketplace_project_id = mp.id) as task_count
      FROM marketplace_projects mp
      JOIN user_profiles cu ON mp.company_user_id = cu.id
      LEFT JOIN company_profiles cp ON cp.user_id = mp.company_user_id
      JOIN user_profiles tu ON mp.talent_user_id = tu.id
      LEFT JOIN talent_profiles tp ON tp.user_id = mp.talent_user_id
      WHERE mp.company_user_id = ? OR mp.talent_user_id = ?
      ORDER BY mp.updated_at DESC
    `).all(auth.session.userId, auth.session.userId)) as any[];

    return NextResponse.json({ success: true, projects: rows });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("projects", "Project workspace");
    console.error("GET /api/user/workspace error:", err);
    return NextResponse.json({ success: false, error: "Failed to load workspace projects." }, { status: 500 });
  }
}

/**
 * POST /api/user/workspace
 * Allows a company to initialize a workspace project directly (or from an existing proposalId idempotently).
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession("company");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const {
      proposalId = null,
      opportunityId = null,
      talentUserId,
      title,
      description = "",
      budgetAmount = 0,
      currency = "USD",
      expectedCompletion = null,
    } = body;

    if (!talentUserId || !title) {
      return NextResponse.json({ success: false, error: "talentUserId and title are required." }, { status: 400 });
    }

    const db = getDb();
    try {
      if (proposalId) {
        const existing = (await db
          .prepare("SELECT id FROM marketplace_projects WHERE proposal_id = ?")
          .get(proposalId)) as { id: string } | undefined;
        if (existing) {
          return NextResponse.json({ success: true, projectId: existing.id, alreadyExists: true });
        }
      }

      const id = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO marketplace_projects (
          id, opportunity_id, proposal_id, company_user_id, talent_user_id,
          title, description, budget_amount, currency, status, start_date, expected_completion,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', CURRENT_DATE, ?, NOW(), NOW())
      `).run(
        id,
        opportunityId,
        proposalId,
        auth.session.userId,
        talentUserId,
        String(title).trim(),
        String(description).trim(),
        Math.max(0, Number(budgetAmount) || 0),
        String(currency || "USD"),
        expectedCompletion || null
      );

      await dispatchNotification({
        userId: talentUserId,
        title: "New Project Workspace Created",
        message: `${auth.session.fullName} initiated workspace "${String(title).trim()}".`,
        type: "project",
        link: "/dashboard/designer/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, projectId: id, message: "Workspace project created." }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Project workspace");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/workspace error:", error);
    return NextResponse.json({ success: false, error: "Failed to create workspace project." }, { status: 500 });
  }
}
