import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationWriteResponse,
  requireUserSession,
  safeJsonParse,
} from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

const ALLOWED_PROJECT_STATUSES = new Set([
  "pending",
  "active",
  "on_hold",
  "under_review",
  "completed",
  "cancelled",
  "disputed",
]);

async function loadAuthorizedWorkspace(projectId: string, userId: string) {
  const db = getDb();
  const project = (await db.prepare(`
    SELECT mp.*, cu.full_name as company_contact_name, cp.company_name, tu.full_name as talent_name
    FROM marketplace_projects mp
    JOIN user_profiles cu ON mp.company_user_id = cu.id
    LEFT JOIN company_profiles cp ON cp.user_id = mp.company_user_id
    JOIN user_profiles tu ON mp.talent_user_id = tu.id
    WHERE mp.id = ?
  `).get(projectId)) as any;

  if (!project) return { notFound: true as const };
  if (project.company_user_id !== userId && project.talent_user_id !== userId) {
    return { forbidden: true as const };
  }
  return { project };
}

async function recalculateCompletion(projectId: string) {
  const db = getDb();
  const milestones = (await db
    .prepare("SELECT status FROM project_milestones WHERE marketplace_project_id = ?")
    .all(projectId)) as Array<{ status: string }>;

  if (milestones.length > 0) {
    const approved = milestones.filter((m) => m.status === "approved").length;
    const pct = Math.round((approved / milestones.length) * 100);
    await db
      .prepare("UPDATE marketplace_projects SET completion_percentage = ?, updated_at = NOW() WHERE id = ?")
      .run(pct, projectId);
    return pct;
  }

  const tasks = (await db
    .prepare("SELECT status FROM project_tasks WHERE marketplace_project_id = ?")
    .all(projectId)) as Array<{ status: string }>;

  if (tasks.length > 0) {
    const completed = tasks.filter((t) => t.status === "completed").length;
    const pct = Math.round((completed / tasks.length) * 100);
    await db
      .prepare("UPDATE marketplace_projects SET completion_percentage = ?, updated_at = NOW() WHERE id = ?")
      .run(pct, projectId);
    return pct;
  }
  return 0;
}

/**
 * GET /api/user/workspace/[id]
 * Returns full project overview, milestones, tasks, deliverables, contracts, invoices & reviews.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await params;
  const db = getDb();

  try {
    const access = await loadAuthorizedWorkspace(id, auth.session.userId);
    if ("notFound" in access) return NextResponse.json({ success: false, error: "Workspace project not found." }, { status: 404 });
    if ("forbidden" in access) return NextResponse.json({ success: false, error: "Unauthorized access." }, { status: 403 });

    const [milestones, tasks, deliverables, contracts, invoices, reviews, disputes] = await Promise.all([
      db.prepare("SELECT * FROM project_milestones WHERE marketplace_project_id = ? ORDER BY order_index ASC, created_at ASC").all(id),
      db.prepare("SELECT * FROM project_tasks WHERE marketplace_project_id = ? ORDER BY created_at DESC").all(id),
      db.prepare("SELECT * FROM project_deliverables WHERE marketplace_project_id = ? ORDER BY created_at DESC").all(id),
      db.prepare("SELECT * FROM marketplace_contracts WHERE marketplace_project_id = ? ORDER BY created_at DESC").all(id),
      db.prepare("SELECT * FROM marketplace_invoices WHERE marketplace_project_id = ? ORDER BY created_at DESC").all(id),
      db.prepare("SELECT * FROM marketplace_reviews WHERE marketplace_project_id = ? ORDER BY created_at DESC").all(id),
      db.prepare("SELECT * FROM marketplace_disputes WHERE marketplace_project_id = ? ORDER BY created_at DESC").all(id),
    ]);

    return NextResponse.json({
      success: true,
      project: access.project,
      milestones,
      tasks,
      deliverables,
      contracts,
      invoices,
      reviews,
      disputes,
    });
  } catch (err) {
    if (isMissingSchemaError(err)) {
      return NextResponse.json({ success: false, pendingMigration: true, error: "Workspace tables pending migration." }, { status: 503 });
    }
    console.error("GET /api/user/workspace/[id] error:", err);
    return NextResponse.json({ success: false, error: "Failed to load workspace details." }, { status: 500 });
  }
}

/**
 * POST /api/user/workspace/[id]
 * Workspace actions:
 * - create_milestone, submit_milestone, approve_milestone, request_milestone_revision
 * - create_task, update_task, add_task_comment
 * - submit_deliverable, review_deliverable (approve / revision_requested)
 * - update_project_status (explicit status change — never auto-completed on upload!)
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await params;
  const db = getDb();

  try {
    const access = await loadAuthorizedWorkspace(id, auth.session.userId);
    if ("notFound" in access) return NextResponse.json({ success: false, error: "Project not found." }, { status: 404 });
    if ("forbidden" in access) return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });

    const { project } = access;
    const isCompany = project.company_user_id === auth.session.userId;
    const peerId = isCompany ? project.talent_user_id : project.company_user_id;
    const body = await req.json();
    const { action } = body;

    // 1. PROJECT STATUS UPDATE (Company approves completion, either party can set under_review/on_hold)
    if (action === "update_project_status") {
      const nextStatus = String(body.status || "");
      if (!ALLOWED_PROJECT_STATUSES.has(nextStatus)) {
        return NextResponse.json({ success: false, error: "Invalid project status." }, { status: 400 });
      }
      if ((nextStatus === "completed" || nextStatus === "cancelled") && !isCompany) {
        return NextResponse.json({ success: false, error: "Only the client company can mark a project completed or cancelled." }, { status: 403 });
      }
      await db.prepare("UPDATE marketplace_projects SET status = ?, updated_at = NOW() WHERE id = ?").run(nextStatus, id);
      if (nextStatus === "completed") {
        await db.prepare("UPDATE marketplace_projects SET completion_percentage = 100 WHERE id = ?").run(id);
      }

      await dispatchNotification({
        userId: peerId,
        title: `Project Status: ${nextStatus.replace("_", " ").toUpperCase()}`,
        message: `"${project.title}" status updated to ${nextStatus.replace("_", " ")} by ${auth.session.fullName}.`,
        type: "project",
        link: isCompany ? "/dashboard/designer/workspace" : "/dashboard/company/workspace",
      });

      return NextResponse.json({ success: true, status: nextStatus, message: "Project status updated." });
    }

    // 2. MILESTONE CREATION
    if (action === "create_milestone") {
      const { title, description = "", dueDate = null, amount = 0, deliverables = [] } = body;
      if (!title || String(title).trim().length < 2) {
        return NextResponse.json({ success: false, error: "Milestone title is required." }, { status: 400 });
      }
      const milestoneId = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO project_milestones (
          id, marketplace_project_id, title, description, due_date, amount, status, deliverables, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?::jsonb, NOW(), NOW())
      `).run(
        milestoneId,
        id,
        String(title).trim(),
        String(description).trim(),
        dueDate || null,
        Math.max(0, Number(amount) || 0),
        JSON.stringify(Array.isArray(deliverables) ? deliverables : [])
      );
      await recalculateCompletion(id);
      return NextResponse.json({ success: true, milestoneId, message: "Milestone added." }, { status: 201 });
    }

    // 3. MILESTONE STATUS / APPROVAL / REVISION
    if (action === "update_milestone_status") {
      const { milestoneId, status, feedback = "" } = body;
      const allowed = new Set(["pending", "in_progress", "submitted", "revision_requested", "approved"]);
      if (!milestoneId || !allowed.has(status)) {
        return NextResponse.json({ success: false, error: "Valid milestoneId and status are required." }, { status: 400 });
      }
      if ((status === "approved" || status === "revision_requested") && !isCompany) {
        return NextResponse.json({ success: false, error: "Only the company can approve or request milestone revisions." }, { status: 403 });
      }

      if (status === "revision_requested") {
        await db.prepare(`
          UPDATE project_milestones SET status = ?, revision_count = revision_count + 1, updated_at = NOW()
          WHERE id = ? AND marketplace_project_id = ?
        `).run(status, milestoneId, id);
      } else {
        await db.prepare(`
          UPDATE project_milestones SET status = ?, updated_at = NOW()
          WHERE id = ? AND marketplace_project_id = ?
        `).run(status, milestoneId, id);
      }

      const completion = await recalculateCompletion(id);

      await dispatchNotification({
        userId: peerId,
        title: `Milestone ${status.replace("_", " ").toUpperCase()}`,
        message: `${auth.session.fullName} updated milestone in "${project.title}" to ${status.replace("_", " ")}.${feedback ? ` Note: ${feedback}` : ""}`,
        type: status === "approved" ? "deliverable" : "milestone",
        link: isCompany ? "/dashboard/designer/workspace" : "/dashboard/company/workspace",
      });

      return NextResponse.json({ success: true, status, completionPercentage: completion });
    }

    // 4. PROJECT TASKS
    if (action === "create_task") {
      const { title, description = "", priority = "medium", dueDate = null, milestoneId = null } = body;
      if (!title || String(title).trim().length < 2) {
        return NextResponse.json({ success: false, error: "Task title is required." }, { status: 400 });
      }
      const taskId = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO project_tasks (
          id, marketplace_project_id, milestone_id, title, description, assignee_user_id, priority, status, due_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', ?, NOW(), NOW())
      `).run(
        taskId,
        id,
        milestoneId || null,
        String(title).trim(),
        String(description).trim(),
        project.talent_user_id,
        ["low", "medium", "high", "urgent"].includes(priority) ? priority : "medium",
        dueDate || null
      );
      await recalculateCompletion(id);
      return NextResponse.json({ success: true, taskId, message: "Task added." }, { status: 201 });
    }

    if (action === "update_task") {
      const { taskId, status, comment } = body;
      if (!taskId) {
        return NextResponse.json({ success: false, error: "taskId is required." }, { status: 400 });
      }
      const existingTask = (await db
        .prepare("SELECT * FROM project_tasks WHERE id = ? AND marketplace_project_id = ?")
        .get(taskId, id)) as any;

      if (!existingTask) {
        return NextResponse.json({ success: false, error: "Task not found." }, { status: 404 });
      }

      const comments = safeJsonParse<any[]>(existingTask.comments, []);
      if (comment && String(comment).trim()) {
        comments.push({
          id: crypto.randomUUID(),
          authorId: auth.session.userId,
          authorName: auth.session.fullName,
          text: String(comment).trim(),
          createdAt: new Date().toISOString(),
        });
      }

      const nextStatus = status && ["todo", "in_progress", "review", "completed"].includes(status)
        ? status
        : existingTask.status;

      await db.prepare(`
        UPDATE project_tasks SET status = ?, comments = ?::jsonb, updated_at = NOW()
        WHERE id = ? AND marketplace_project_id = ?
      `).run(nextStatus, JSON.stringify(comments), taskId, id);

      await recalculateCompletion(id);
      return NextResponse.json({ success: true, status: nextStatus, comments });
    }

    // 5. DELIVERABLE SUBMISSION & REVIEW (Never auto-completes project!)
    if (action === "submit_deliverable") {
      const { title, notes = "", files = [], milestoneId = null } = body;
      if (!title || String(title).trim().length < 2) {
        return NextResponse.json({ success: false, error: "Deliverable title is required." }, { status: 400 });
      }

      const countRow = (await db
        .prepare("SELECT COUNT(*)::int as cnt FROM project_deliverables WHERE marketplace_project_id = ? AND title = ?")
        .get(id, String(title).trim())) as { cnt: number } | undefined;

      const version = (countRow?.cnt || 0) + 1;
      const deliverableId = crypto.randomUUID();

      await db.prepare(`
        INSERT INTO project_deliverables (
          id, marketplace_project_id, milestone_id, submitted_by, title, notes, files, version, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, 'submitted', NOW(), NOW())
      `).run(
        deliverableId,
        id,
        milestoneId || null,
        auth.session.userId,
        String(title).trim(),
        String(notes).trim(),
        JSON.stringify(Array.isArray(files) ? files : []),
        version
      );

      if (milestoneId) {
        await db.prepare("UPDATE project_milestones SET status = 'submitted', updated_at = NOW() WHERE id = ?").run(milestoneId);
      }

      await dispatchNotification({
        userId: peerId,
        title: "New Deliverable Submitted (v" + version + ")",
        message: `${auth.session.fullName} submitted deliverable "${String(title).trim()}" for "${project.title}". Review required.`,
        type: "deliverable",
        link: isCompany ? "/dashboard/designer/workspace" : "/dashboard/company/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, deliverableId, version, message: "Deliverable submitted for review." }, { status: 201 });
    }

    if (action === "review_deliverable") {
      if (!isCompany) {
        return NextResponse.json({ success: false, error: "Only the client company can approve or request revisions on deliverables." }, { status: 403 });
      }
      const { deliverableId, decision, feedback = "" } = body;
      if (!deliverableId || !["approved", "revision_requested"].includes(decision)) {
        return NextResponse.json({ success: false, error: "deliverableId and valid decision are required." }, { status: 400 });
      }

      await db.prepare(`
        UPDATE project_deliverables
        SET status = ?, reviewer_feedback = ?, reviewed_by = ?, reviewed_at = NOW(), updated_at = NOW()
        WHERE id = ? AND marketplace_project_id = ?
      `).run(decision, String(feedback).trim(), auth.session.userId, deliverableId, id);

      await dispatchNotification({
        userId: peerId,
        title: decision === "approved" ? "Deliverable Approved" : "Revision Requested on Deliverable",
        message: `${auth.session.fullName} marked deliverable in "${project.title}" as ${decision.replace("_", " ")}.${feedback ? ` Feedback: ${feedback}` : ""}`,
        type: "deliverable",
        link: "/dashboard/designer/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, decision, message: "Deliverable review saved." });
    }

    return NextResponse.json({ success: false, error: "Unsupported workspace action." }, { status: 400 });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Workspace actions");
    console.error("POST /api/user/workspace/[id] error:", err);
    return NextResponse.json({ success: false, error: "Workspace operation failed." }, { status: 500 });
  }
}
