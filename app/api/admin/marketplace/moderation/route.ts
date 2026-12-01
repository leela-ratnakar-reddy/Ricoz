import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/admin/auth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, writeUserAuditLog } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/marketplace/moderation
 * Returns safety reports, reported reviews, and opportunity moderation queues.
 */
export async function GET(req: NextRequest) {
  const auth = await requirePermission("users.view", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  let reports: any[] = [];
  let reportedReviews: any[] = [];
  let pendingMigration = false;

  try {
    reports = (await db.prepare(`
      SELECT r.*, u.full_name as reporter_name
      FROM safety_reports r
      JOIN user_profiles u ON r.reporter_id = u.id
      ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
      LIMIT 100
    `).all()) as any[];
  } catch (err) {
    if (isMissingSchemaError(err)) pendingMigration = true;
  }

  try {
    reportedReviews = (await db.prepare(`
      SELECT r.*, ru.full_name as reviewer_name, tu.full_name as reviewee_name
      FROM marketplace_reviews r
      JOIN user_profiles ru ON r.reviewer_id = ru.id
      JOIN user_profiles tu ON r.reviewee_id = tu.id
      WHERE r.is_reported = TRUE OR r.moderation_status != 'published'
      ORDER BY r.updated_at DESC
      LIMIT 50
    `).all()) as any[];
  } catch {}

  const opportunities = (await db.prepare(`
    SELECT id, title, company_name, status, industry, created_at
    FROM client_projects
    ORDER BY created_at DESC LIMIT 50
  `).all()) as any[];

  return NextResponse.json({
    success: true,
    reports,
    reportedReviews,
    opportunities,
    pendingMigration,
  });
}

/**
 * PATCH /api/admin/marketplace/moderation
 * Authorized admin moderation actions (all recorded to audit_logs):
 * - review_report: update safety_reports status + optional warning / suspension
 * - moderate_review: set review moderation_status ('published' | 'hidden' | 'removed')
 * - moderate_opportunity: pause/close/flag an opportunity
 * - user_account_action: warn, suspend, or reactivate user account
 */
export async function PATCH(req: NextRequest) {
  const auth = await requirePermission("users.manage", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { action } = body;
    const db = getDb();

    if (action === "review_report") {
      const { reportId, status, moderationNotes = "" } = body;
      if (!reportId || !["under_review", "action_taken", "dismissed", "appealed"].includes(status)) {
        return NextResponse.json({ success: false, error: "Valid reportId and status required." }, { status: 400 });
      }
      try {
        await db.prepare(`
          UPDATE safety_reports
          SET status = ?, admin_reviewer_id = ?, moderation_notes = ?, updated_at = NOW()
          WHERE id = ?
        `).run(status, auth.user.id, String(moderationNotes).trim(), reportId);

        await writeUserAuditLog({
          actorId: auth.user.id,
          actorName: auth.user.fullName,
          actorRole: auth.user.role,
          action: `moderation.report.${status}`,
          entityType: "safety_report",
          entityId: reportId,
          summary: `Report ${reportId} reviewed (${status}): ${moderationNotes}`,
        });

        return NextResponse.json({ success: true, status });
      } catch (err) {
        if (isMissingSchemaError(err)) {
          return NextResponse.json({ success: false, pendingMigration: true, error: "Safety reports pending migration." }, { status: 503 });
        }
        throw err;
      }
    }

    if (action === "moderate_review") {
      const { reviewId, moderationStatus } = body;
      if (!reviewId || !["published", "hidden", "removed"].includes(moderationStatus)) {
        return NextResponse.json({ success: false, error: "Valid reviewId and moderationStatus required." }, { status: 400 });
      }
      try {
        await db.prepare(`
          UPDATE marketplace_reviews SET moderation_status = ?, is_reported = FALSE, updated_at = NOW() WHERE id = ?
        `).run(moderationStatus, reviewId);

        await writeUserAuditLog({
          actorId: auth.user.id,
          actorName: auth.user.fullName,
          actorRole: auth.user.role,
          action: `moderation.review.${moderationStatus}`,
          entityType: "marketplace_review",
          entityId: reviewId,
          summary: `Review ${reviewId} set to ${moderationStatus}.`,
        });
        return NextResponse.json({ success: true, moderationStatus });
      } catch (err) {
        if (isMissingSchemaError(err)) {
          return NextResponse.json({ success: false, pendingMigration: true, error: "Reviews pending migration." }, { status: 503 });
        }
        throw err;
      }
    }

    if (action === "moderate_opportunity") {
      const { projectId, status, reason = "" } = body;
      if (!projectId || !["Active", "Paused", "Closed"].includes(status)) {
        return NextResponse.json({ success: false, error: "Valid projectId and status required." }, { status: 400 });
      }
      const proj = (await db.prepare("SELECT company_user_id, title FROM client_projects WHERE id = ?").get(projectId)) as any;
      if (!proj) return NextResponse.json({ success: false, error: "Opportunity not found." }, { status: 404 });

      await db.prepare("UPDATE client_projects SET status = ?, updated_at = NOW() WHERE id = ?").run(status, projectId);
      await writeUserAuditLog({
        actorId: auth.user.id,
        actorName: auth.user.fullName,
        actorRole: auth.user.role,
        action: `moderation.opportunity.${status.toLowerCase()}`,
        entityType: "client_project",
        entityId: projectId,
        summary: `Opportunity "${proj.title}" moderated to ${status}. Reason: ${reason}`,
      });

      if (status !== "Active" && proj.company_user_id) {
        await dispatchNotification({
          userId: proj.company_user_id,
          title: `Opportunity Moderation Update: ${proj.title}`,
          message: `Administrator updated your opportunity status to ${status}.${reason ? ` Reason: ${reason}` : ""}`,
          type: "warning",
          sendEmail: true,
        });
      }

      return NextResponse.json({ success: true, status });
    }

    if (action === "user_account_action") {
      const { userId, decision, reason = "" } = body;
      if (!userId || !["warn", "suspend", "reactivate"].includes(decision)) {
        return NextResponse.json({ success: false, error: "Valid userId and decision (warn | suspend | reactivate) required." }, { status: 400 });
      }

      if (decision === "suspend") {
        await db.prepare("UPDATE user_profiles SET status = 'suspended', updated_at = NOW() WHERE id = ?").run(userId);
      } else if (decision === "reactivate") {
        await db.prepare("UPDATE user_profiles SET status = 'active', updated_at = NOW() WHERE id = ?").run(userId);
      }

      await writeUserAuditLog({
        actorId: auth.user.id,
        actorName: auth.user.fullName,
        actorRole: auth.user.role,
        action: `moderation.user.${decision}`,
        entityType: "user_profile",
        entityId: userId,
        summary: `Admin ${auth.user.fullName} executed ${decision} on user ${userId}. Reason: ${reason}`,
      });

      await dispatchNotification({
        userId,
        title: decision === "suspend" ? "Account Suspended" : decision === "reactivate" ? "Account Reactivated" : "Account Safety Warning",
        message:
          decision === "suspend"
            ? `Your KRAFTYN account has been suspended pending trust review.${reason ? ` Reason: ${reason}` : ""}`
            : decision === "reactivate"
            ? "Your KRAFTYN account has been reactivated."
            : `Trust & Safety warning issued: ${reason || "Please review KRAFTYN community guidelines."}`,
        type: "warning",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, decision });
    }

    return NextResponse.json({ success: false, error: "Invalid moderation action." }, { status: 400 });
  } catch (error) {
    console.error("PATCH /api/admin/marketplace/moderation error:", error);
    return NextResponse.json({ success: false, error: "Moderation action failed." }, { status: 500 });
  }
}
