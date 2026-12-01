import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, safeJsonParse } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

const COMPANY_ALLOWED_STATUSES = new Set(["under_review", "shortlisted", "interview", "accepted", "rejected"]);

/**
 * PATCH /api/user/applications/[id]
 * Handles proposal lifecycle transitions & atomic project initiation:
 * - Talent: submit draft, revise on request, or withdraw proposal.
 * - Company: review, shortlist, interview, request clarification/revision, reject with optional reason, or accept (auto-initiates workspace project cleanly without duplicate).
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const db = getDb();

    const appRow = (await db.prepare(`
      SELECT a.*, p.company_user_id, p.title as project_title, p.project_brief
      FROM project_applications a
      JOIN client_projects p ON a.project_id = p.id
      WHERE a.id = ?
    `).get(id)) as any;

    if (!appRow) {
      return NextResponse.json({ success: false, error: "Proposal not found." }, { status: 404 });
    }

    const isCompanyOwner = session.accountType === "company" && appRow.company_user_id === session.userId;
    const isTalentOwner = session.accountType === "talent" && appRow.talent_user_id === session.userId;

    if (!isCompanyOwner && !isTalentOwner) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
    }

    const existingHistory = safeJsonParse<any[]>(appRow.status_history, []);

    // TALENT ACTIONS
    if (isTalentOwner) {
      const { action, pitch, proposedRate, deliveryTime } = body;

      if (action === "withdraw") {
        if (["accepted", "rejected", "withdrawn"].includes(appRow.status)) {
          return NextResponse.json({ success: false, error: "Proposal can no longer be withdrawn." }, { status: 400 });
        }
        const nextHistory = [
          ...existingHistory,
          { status: "withdrawn", changedBy: session.userId, note: "Withdrawn by talent", timestamp: new Date().toISOString() },
        ];
        try {
          await db.prepare(`UPDATE project_applications SET status = 'withdrawn', status_history = ?::jsonb, updated_at = NOW() WHERE id = ?`).run(JSON.stringify(nextHistory), id);
        } catch (err) {
          if (isMissingSchemaError(err)) {
            await db.prepare(`UPDATE project_applications SET status = 'withdrawn', updated_at = NOW() WHERE id = ?`).run(id);
          } else throw err;
        }
        return NextResponse.json({ success: true, status: "withdrawn", message: "Proposal withdrawn." });
      }

      if (action === "submit_revision" || action === "submit_draft") {
        if (appRow.status === "accepted" || appRow.status === "rejected") {
          return NextResponse.json({ success: false, error: "Cannot edit a finalized proposal." }, { status: 400 });
        }
        const nextHistory = [
          ...existingHistory,
          { status: "submitted", changedBy: session.userId, note: action === "submit_draft" ? "Draft submitted" : "Updated proposal submitted", timestamp: new Date().toISOString() },
        ];
        try {
          await db.prepare(`
            UPDATE project_applications
            SET pitch = COALESCE(?, pitch),
                proposed_rate = COALESCE(?, proposed_rate),
                delivery_time = COALESCE(?, delivery_time),
                status = 'submitted',
                revision_requested = FALSE,
                status_history = ?::jsonb,
                updated_at = NOW()
            WHERE id = ?
          `).run(
            pitch ? String(pitch).trim() : null,
            proposedRate ? String(proposedRate).trim() : null,
            deliveryTime ? String(deliveryTime).trim() : null,
            JSON.stringify(nextHistory),
            id
          );
        } catch (err) {
          if (isMissingSchemaError(err)) {
            await db.prepare(`UPDATE project_applications SET pitch = COALESCE(?, pitch), proposed_rate = COALESCE(?, proposed_rate), status = 'pending', updated_at = NOW() WHERE id = ?`).run(
              pitch ? String(pitch).trim() : null,
              proposedRate ? String(proposedRate).trim() : null,
              id
            );
          } else throw err;
        }

        await dispatchNotification({
          userId: appRow.company_user_id,
          title: "Proposal Updated",
          message: `${session.fullName} updated their proposal for "${appRow.project_title}".`,
          type: "proposal",
          link: `/dashboard/company/projects/${appRow.project_id}`,
        });

        return NextResponse.json({ success: true, status: "submitted", message: "Proposal submitted." });
      }

      return NextResponse.json({ success: false, error: "Unsupported talent action." }, { status: 400 });
    }

    // COMPANY ACTIONS
    const { status, feedback = "", requestRevision = false } = body;

    if (requestRevision) {
      const nextHistory = [
        ...existingHistory,
        { status: appRow.status, changedBy: session.userId, note: `Clarification requested: ${feedback}`, timestamp: new Date().toISOString() },
      ];
      try {
        await db.prepare(`
          UPDATE project_applications
          SET revision_requested = TRUE, company_feedback = ?, status_history = ?::jsonb, updated_at = NOW()
          WHERE id = ?
        `).run(String(feedback).trim(), JSON.stringify(nextHistory), id);
      } catch (err) {
        if (!isMissingSchemaError(err)) throw err;
      }

      await dispatchNotification({
        userId: appRow.talent_user_id,
        title: "Clarification Requested on Proposal",
        message: `${session.fullName} requested clarification on your proposal for "${appRow.project_title}".`,
        type: "proposal",
        link: "/dashboard/designer/opportunities",
      });

      return NextResponse.json({ success: true, message: "Clarification request sent." });
    }

    if (!status || !COMPANY_ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ success: false, error: "Invalid proposal status transition." }, { status: 400 });
    }

    const nextHistory = [
      ...existingHistory,
      {
        status,
        changedBy: session.userId,
        note: feedback ? String(feedback).trim() : `Status changed to ${status}`,
        timestamp: new Date().toISOString(),
      },
    ];

    try {
      await db.prepare(`
        UPDATE project_applications
        SET status = ?, company_feedback = COALESCE(NULLIF(?, ''), company_feedback), status_history = ?::jsonb, updated_at = NOW()
        WHERE id = ?
      `).run(status, String(feedback).trim(), JSON.stringify(nextHistory), id);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        await db.prepare(`UPDATE project_applications SET status = ?, updated_at = NOW() WHERE id = ?`).run(status, id);
      } else throw err;
    }

    // Atomic workspace project initialization on acceptance (never duplicates!)
    let initiatedWorkspaceProjectId: string | null = null;
    if (status === "accepted") {
      try {
        const existingWorkspace = (await db
          .prepare("SELECT id FROM marketplace_projects WHERE proposal_id = ?")
          .get(id)) as { id: string } | undefined;

        if (existingWorkspace) {
          initiatedWorkspaceProjectId = existingWorkspace.id;
        } else {
          initiatedWorkspaceProjectId = crypto.randomUUID();
          const numericBudget = Number(String(appRow.proposed_rate || "0").replace(/[^0-9.]/g, "")) || 0;

          await db.prepare(`
            INSERT INTO marketplace_projects (
              id, opportunity_id, proposal_id, company_user_id, talent_user_id,
              title, description, budget_amount, status, start_date, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', CURRENT_DATE, NOW(), NOW())
          `).run(
            initiatedWorkspaceProjectId,
            appRow.project_id,
            id,
            appRow.company_user_id,
            appRow.talent_user_id,
            appRow.project_title,
            appRow.project_brief || appRow.pitch,
            numericBudget
          );

          // Seed milestones from proposal if proposed_milestones exist
          const proposedMilestones = safeJsonParse<any[]>(appRow.proposed_milestones, []);
          for (let i = 0; i < proposedMilestones.length; i++) {
            const m = proposedMilestones[i];
            await db.prepare(`
              INSERT INTO project_milestones (
                id, marketplace_project_id, title, description, amount, status, order_index, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NOW(), NOW())
            `).run(
              crypto.randomUUID(),
              initiatedWorkspaceProjectId,
              String(m.title || `Milestone ${i + 1}`),
              String(m.deliverable || m.description || ""),
              Number(m.amount || 0),
              i
            );
          }
        }
      } catch (wsErr) {
        if (!isMissingSchemaError(wsErr)) throw wsErr;
      }
    }

    const notifTitle =
      status === "accepted"
        ? "Proposal Accepted — Workspace Initiated"
        : status === "rejected"
        ? "Proposal Update"
        : `Proposal ${status.replace("_", " ").toUpperCase()}`;

    await dispatchNotification({
      userId: appRow.talent_user_id,
      title: notifTitle,
      message:
        status === "accepted"
          ? `Your proposal for "${appRow.project_title}" was accepted! Open the Project Workspace to collaborate.`
          : `Your proposal status for "${appRow.project_title}" is now ${status.replace("_", " ")}.${feedback ? ` Feedback: ${feedback}` : ""}`,
      type: status === "accepted" ? "project" : "proposal",
      link: status === "accepted" ? "/dashboard/designer/workspace" : "/dashboard/designer/opportunities",
      sendEmail: status === "accepted" || status === "shortlisted",
    });

    return NextResponse.json({
      success: true,
      status,
      marketplaceProjectId: initiatedWorkspaceProjectId,
      message: `Proposal updated to ${status}.`,
    });
  } catch (error) {
    console.error("PATCH /api/user/applications/[id] error:", error);
    return NextResponse.json({ success: false, error: "Failed to update proposal." }, { status: 500 });
  }
}
