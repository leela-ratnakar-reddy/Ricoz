import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
  safeJsonParse,
} from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/disputes
 * Lists disputes involving the authenticated user.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const disputes = (await db.prepare(`
      SELECT d.*, p.title as project_title, ou.full_name as opened_by_name, ru.full_name as respondent_name
      FROM marketplace_disputes d
      JOIN marketplace_projects p ON d.marketplace_project_id = p.id
      JOIN user_profiles ou ON d.opened_by = ou.id
      JOIN user_profiles ru ON d.respondent_id = ru.id
      WHERE d.opened_by = ? OR d.respondent_id = ?
      ORDER BY d.updated_at DESC
    `).all(auth.session.userId, auth.session.userId)) as any[];

    return NextResponse.json({ success: true, disputes });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("disputes", "Dispute management");
    console.error("GET /api/user/disputes error:", err);
    return NextResponse.json({ success: false, error: "Failed to load disputes." }, { status: 500 });
  }
}

/**
 * POST /api/user/disputes
 * Opens a new formal dispute on an active/existing project.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { marketplaceProjectId, category = "other", description, evidence = [] } = await req.json();
    if (!marketplaceProjectId || !description || String(description).trim().length < 15) {
      return NextResponse.json(
        { success: false, error: "marketplaceProjectId and a detailed description (15+ chars) are required." },
        { status: 400 }
      );
    }

    const allowedCategories = new Set([
      "deliverable_quality",
      "milestone_delay",
      "payment_dispute",
      "scope_creep",
      "communication",
      "other",
    ]);
    if (!allowedCategories.has(category)) {
      return NextResponse.json({ success: false, error: "Invalid dispute category." }, { status: 400 });
    }

    const db = getDb();
    try {
      const project = (await db.prepare("SELECT * FROM marketplace_projects WHERE id = ?").get(marketplaceProjectId)) as any;
      if (!project || (project.company_user_id !== auth.session.userId && project.talent_user_id !== auth.session.userId)) {
        return NextResponse.json({ success: false, error: "Project not found or unauthorized." }, { status: 403 });
      }

      const respondentId =
        project.company_user_id === auth.session.userId ? project.talent_user_id : project.company_user_id;

      const disputeId = crypto.randomUUID();
      const disputeRef = `DSP-${String(Date.now()).slice(-6)}`;
      const statusHistory = [
        { status: "open", actorId: auth.session.userId, note: "Dispute opened by participant", timestamp: new Date().toISOString() },
      ];

      await db.prepare(`
        INSERT INTO marketplace_disputes (
          id, dispute_ref, marketplace_project_id, opened_by, respondent_id,
          category, description, evidence, status, status_history, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, 'open', ?::jsonb, NOW(), NOW())
      `).run(
        disputeId,
        disputeRef,
        marketplaceProjectId,
        auth.session.userId,
        respondentId,
        category,
        String(description).trim(),
        JSON.stringify(Array.isArray(evidence) ? evidence : []),
        JSON.stringify(statusHistory)
      );

      await db.prepare("UPDATE marketplace_projects SET status = 'disputed', updated_at = NOW() WHERE id = ?").run(marketplaceProjectId);

      await dispatchNotification({
        userId: respondentId,
        title: `Dispute Opened (${disputeRef})`,
        message: `${auth.session.fullName} opened a dispute on "${project.title}". Please respond in your workspace.`,
        type: "dispute",
        link: respondentId === project.company_user_id ? "/dashboard/company/workspace" : "/dashboard/designer/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, disputeId, disputeRef, status: "open" }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Dispute management");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/disputes error:", error);
    return NextResponse.json({ success: false, error: "Failed to open dispute." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/disputes
 * Allows participating parties to append formal responses and evidence to an open dispute.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { disputeId, responseText, evidence = [] } = await req.json();
    if (!disputeId || !responseText || String(responseText).trim().length < 5) {
      return NextResponse.json({ success: false, error: "disputeId and responseText are required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const dispute = (await db.prepare("SELECT * FROM marketplace_disputes WHERE id = ?").get(disputeId)) as any;
      if (!dispute || (dispute.opened_by !== auth.session.userId && dispute.respondent_id !== auth.session.userId)) {
        return NextResponse.json({ success: false, error: "Dispute not found or unauthorized." }, { status: 403 });
      }
      if (["resolved", "closed"].includes(dispute.status)) {
        return NextResponse.json({ success: false, error: "Cannot reply to a closed or resolved dispute." }, { status: 400 });
      }

      const responses = safeJsonParse<any[]>(dispute.responses, []);
      responses.push({
        id: crypto.randomUUID(),
        authorId: auth.session.userId,
        authorName: auth.session.fullName,
        text: String(responseText).trim(),
        evidence: Array.isArray(evidence) ? evidence : [],
        createdAt: new Date().toISOString(),
      });

      await db.prepare(`
        UPDATE marketplace_disputes SET responses = ?::jsonb, updated_at = NOW() WHERE id = ?
      `).run(JSON.stringify(responses), disputeId);

      const peerId = dispute.opened_by === auth.session.userId ? dispute.respondent_id : dispute.opened_by;
      await dispatchNotification({
        userId: peerId,
        title: `New Response on Dispute ${dispute.dispute_ref}`,
        message: `${auth.session.fullName} posted a formal response on dispute ${dispute.dispute_ref}.`,
        type: "dispute",
      });

      return NextResponse.json({ success: true, responses });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Dispute management");
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/user/disputes error:", error);
    return NextResponse.json({ success: false, error: "Failed to append dispute response." }, { status: 500 });
  }
}
