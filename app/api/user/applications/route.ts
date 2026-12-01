import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/applications
 * Returns proposals/applications:
 * - Talent: proposals submitted by the talent user.
 * - Company: proposals received on opportunities owned by the company.
 */
export async function GET() {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const db = getDb();
    try {
      let rows: any[] = [];
      if (session.accountType === "talent") {
        rows = (await db.prepare(`
          SELECT a.*, p.title as project_title, p.company_name, p.budget_range as project_budget
          FROM project_applications a
          JOIN client_projects p ON a.project_id = p.id
          WHERE a.talent_user_id = ?
          ORDER BY a.created_at DESC
        `).all(session.userId)) as any[];
      } else {
        rows = (await db.prepare(`
          SELECT a.*, p.title as project_title, u.full_name as talent_name, u.email as talent_email,
                 u.is_verified as talent_verified, t.headline as talent_headline, t.years_experience, t.hourly_rate as talent_hourly_rate
          FROM project_applications a
          JOIN client_projects p ON a.project_id = p.id
          JOIN user_profiles u ON a.talent_user_id = u.id
          LEFT JOIN talent_profiles t ON t.user_id = u.id
          WHERE p.company_user_id = ?
          ORDER BY a.created_at DESC
        `).all(session.userId)) as any[];
      }

      return NextResponse.json({ success: true, applications: rows });
    } catch (dbErr: any) {
      if (isMissingSchemaError(dbErr)) {
        return NextResponse.json({ success: true, applications: [], pendingMigration: true });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("GET /api/user/applications error:", error);
    return NextResponse.json({ success: false, error: "Failed to retrieve applications." }, { status: 500 });
  }
}

/**
 * POST /api/user/applications
 * Talent submits (or saves draft of) a detailed proposal for an opportunity.
 * Enforces ownership, prevents duplicate active proposals, and records status history.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    if (session.accountType !== "talent") {
      return NextResponse.json(
        { success: false, error: "Only talent accounts can submit proposals." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      projectId,
      pitch,
      proposedRate = "",
      pricingModel = "fixed",
      deliveryTime = "",
      relevantSkills = [],
      portfolioItemIds = [],
      proposedMilestones = [],
      attachments = [],
      screeningAnswers = [],
      saveAsDraft = false,
    } = body;

    if (!projectId || typeof projectId !== "string") {
      return NextResponse.json({ success: false, error: "Project ID is required." }, { status: 400 });
    }
    if (!pitch || typeof pitch !== "string" || pitch.trim().length < 10) {
      return NextResponse.json(
        { success: false, error: "Proposal cover letter must be at least 10 characters." },
        { status: 400 }
      );
    }

    const db = getDb();
    const applicationId = crypto.randomUUID();
    const initialStatus = saveAsDraft ? "draft" : "submitted";

    const project = (await db
      .prepare("SELECT id, company_user_id, title, status FROM client_projects WHERE id = ?")
      .get(projectId)) as { id: string; company_user_id: string; title: string; status: string } | undefined;

    if (!project) {
      return NextResponse.json({ success: false, error: "Selected opportunity does not exist." }, { status: 404 });
    }
    if (["Closed", "Paused", "Draft"].includes(project.status)) {
      return NextResponse.json({ success: false, error: "This opportunity is not accepting new proposals." }, { status: 400 });
    }

    // Prevent duplicate active proposals (withdrawn/rejected may reapply)
    const existingApp = (await db
      .prepare(
        "SELECT id, status FROM project_applications WHERE project_id = ? AND talent_user_id = ? AND status NOT IN ('withdrawn', 'rejected')"
      )
      .get(projectId, session.userId)) as { id: string; status: string } | undefined;

    if (existingApp) {
      return NextResponse.json(
        { success: false, error: "You already have an active proposal for this opportunity." },
        { status: 409 }
      );
    }

    const historyEntry = [
      {
        status: initialStatus,
        changedBy: session.userId,
        note: saveAsDraft ? "Proposal draft created" : "Proposal submitted",
        timestamp: new Date().toISOString(),
      },
    ];

    try {
      await db.prepare(`
        INSERT INTO project_applications (
          id, project_id, talent_user_id, pitch, proposed_rate, status,
          pricing_model, delivery_time, relevant_skills, portfolio_item_ids,
          proposed_milestones, attachments, screening_answers, status_history,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, NOW(), NOW())
      `).run(
        applicationId,
        projectId,
        session.userId,
        pitch.trim(),
        String(proposedRate).trim(),
        initialStatus,
        pricingModel === "hourly" ? "hourly" : "fixed",
        String(deliveryTime).trim(),
        JSON.stringify(Array.isArray(relevantSkills) ? relevantSkills : []),
        JSON.stringify(Array.isArray(portfolioItemIds) ? portfolioItemIds : []),
        JSON.stringify(Array.isArray(proposedMilestones) ? proposedMilestones : []),
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
        JSON.stringify(Array.isArray(screeningAnswers) ? screeningAnswers : []),
        JSON.stringify(historyEntry)
      );
    } catch (insertErr: any) {
      if (isMissingSchemaError(insertErr)) {
        // Fallback insert using existing V4 columns
        await db.prepare(`
          INSERT INTO project_applications (
            id, project_id, talent_user_id, pitch, proposed_rate, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())
        `).run(applicationId, projectId, session.userId, pitch.trim(), String(proposedRate).trim(), initialStatus === "draft" ? "pending" : "pending");
      } else {
        throw insertErr;
      }
    }

    if (!saveAsDraft && project.company_user_id) {
      await dispatchNotification({
        userId: project.company_user_id,
        title: "New Proposal Received",
        message: `${session.fullName} submitted a proposal for "${project.title}".`,
        type: "proposal",
        link: `/dashboard/company/projects/${project.id}`,
        sendEmail: true,
      });
    }

    return NextResponse.json(
      {
        success: true,
        applicationId,
        status: initialStatus,
        message: saveAsDraft ? "Proposal draft saved." : "Proposal submitted successfully.",
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/user/applications error:", error);
    return NextResponse.json({ success: false, error: "Failed to submit proposal." }, { status: 500 });
  }
}
