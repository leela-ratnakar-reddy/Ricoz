import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { requirePermission } from "@/lib/admin/auth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, writeUserAuditLog } from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/marketplace/oversight
 * Cross-marketplace oversight: Contracts, Invoices & Payment Transactions,
 * Skill Assessments, Referrals, Active Workspace Projects, and Real Marketplace Analytics.
 */
export async function GET(req: NextRequest) {
  const auth = await requirePermission("reports.view", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  let contracts: any[] = [];
  let invoices: any[] = [];
  let transactions: any[] = [];
  let assessments: any[] = [];
  let referrals: any[] = [];
  let projects: any[] = [];
  let pendingMigration = false;

  const [usersRow, oppsRow, appsRow] = await Promise.all([
    db.prepare(`
      SELECT
        COUNT(*)::int as total_users,
        COUNT(*) FILTER (WHERE account_type = 'talent' AND status = 'active')::int as active_talents,
        COUNT(*) FILTER (WHERE account_type = 'company' AND status = 'active')::int as active_companies,
        COUNT(*) FILTER (WHERE is_verified = TRUE)::int as verified_users,
        COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int as new_registrations_30d
      FROM user_profiles
    `).get() as Promise<any>,
    db.prepare("SELECT COUNT(*)::int as total_opps FROM client_projects").get() as Promise<any>,
    db.prepare("SELECT COUNT(*)::int as total_apps FROM project_applications").get() as Promise<any>,
  ]);

  try {
    contracts = (await db.prepare(`
      SELECT c.*, p.title as project_title, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_contracts c
      JOIN marketplace_projects p ON c.marketplace_project_id = p.id
      JOIN user_profiles cu ON c.company_user_id = cu.id
      JOIN user_profiles tu ON c.talent_user_id = tu.id
      ORDER BY c.updated_at DESC LIMIT 50
    `).all()) as any[];

    invoices = (await db.prepare(`
      SELECT i.*, p.title as project_title, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_invoices i
      JOIN marketplace_projects p ON i.marketplace_project_id = p.id
      JOIN user_profiles cu ON i.company_user_id = cu.id
      JOIN user_profiles tu ON i.talent_user_id = tu.id
      ORDER BY i.created_at DESC LIMIT 50
    `).all()) as any[];

    transactions = (await db.prepare(`SELECT * FROM payment_transactions ORDER BY created_at DESC LIMIT 50`).all()) as any[];
    assessments = (await db.prepare(`
      SELECT s.*, (SELECT COUNT(*)::int FROM assessment_attempts a WHERE a.assessment_id = s.id) as attempt_count
      FROM skill_assessments s ORDER BY s.created_at DESC LIMIT 50
    `).all()) as any[];
    referrals = (await db.prepare(`
      SELECT r.*, ru.full_name as referrer_name, tu.full_name as referred_name
      FROM referrals r
      JOIN user_profiles ru ON r.referrer_id = ru.id
      JOIN user_profiles tu ON r.referred_user_id = tu.id
      ORDER BY r.created_at DESC LIMIT 50
    `).all()) as any[];
    projects = (await db.prepare(`
      SELECT mp.*, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_projects mp
      JOIN user_profiles cu ON mp.company_user_id = cu.id
      JOIN user_profiles tu ON mp.talent_user_id = tu.id
      ORDER BY mp.updated_at DESC LIMIT 50
    `).all()) as any[];
  } catch (err) {
    if (isMissingSchemaError(err)) pendingMigration = true;
  }

  const paidVolume = invoices
    .filter((i) => i.status === "paid")
    .reduce((acc, i) => acc + Number(i.total_amount || 0), 0);

  return NextResponse.json({
    success: true,
    pendingMigration,
    analytics: {
      ...usersRow,
      publishedOpportunities: Number(oppsRow?.total_opps || 0),
      totalApplications: Number(appsRow?.total_apps || 0),
      activeProjects: projects.filter((p) => p.status === "active").length,
      completedProjects: projects.filter((p) => p.status === "completed").length,
      verifiedPaymentVolume: paidVolume,
    },
    contracts,
    invoices,
    transactions,
    assessments,
    referrals,
    projects,
  });
}

/**
 * POST /api/admin/marketplace/oversight
 * Creates new Skill Assessment questions or updates Referral approval state.
 */
export async function POST(req: NextRequest) {
  const auth = await requirePermission("users.manage", req);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { action } = body;
    const db = getDb();

    if (action === "create_assessment") {
      const { title, category = "Design Systems", skillName, description = "", durationMinutes = 20, passingScore = 70, questions = [] } = body;
      if (!title || !skillName || !Array.isArray(questions) || questions.length === 0) {
        return NextResponse.json({ success: false, error: "Title, skillName, and at least 1 question are required." }, { status: 400 });
      }
      try {
        const id = crypto.randomUUID();
        await db.prepare(`
          INSERT INTO skill_assessments (
            id, title, category, skill_name, description, duration_minutes, passing_score, questions, is_active, created_by_admin_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, TRUE, ?, NOW(), NOW())
        `).run(
          id,
          String(title).trim(),
          String(category).trim(),
          String(skillName).trim(),
          String(description).trim(),
          Math.max(5, Number(durationMinutes) || 20),
          Math.min(100, Math.max(10, Number(passingScore) || 70)),
          JSON.stringify(questions),
          auth.user.id
        );

        await writeUserAuditLog({
          actorId: auth.user.id,
          actorName: auth.user.fullName,
          actorRole: auth.user.role,
          action: "assessment.create",
          entityType: "skill_assessment",
          entityId: id,
          summary: `Created skill assessment "${title}" (${skillName}).`,
        });

        return NextResponse.json({ success: true, assessmentId: id }, { status: 201 });
      } catch (err) {
        if (isMissingSchemaError(err)) {
          return NextResponse.json({ success: false, pendingMigration: true, error: "Assessments table pending migration." }, { status: 503 });
        }
        throw err;
      }
    }

    if (action === "update_referral") {
      const { referralId, status, rewardStatus, rewardAmount = 0, adminNotes = "" } = body;
      if (!referralId || !["pending", "qualified", "rejected"].includes(status)) {
        return NextResponse.json({ success: false, error: "Valid referralId and status required." }, { status: 400 });
      }
      try {
        await db.prepare(`
          UPDATE referrals
          SET status = ?, reward_status = ?, reward_amount = ?, admin_notes = ?, updated_at = NOW()
          WHERE id = ?
        `).run(
          status,
          rewardStatus || "not_eligible",
          Math.max(0, Number(rewardAmount) || 0),
          String(adminNotes).trim(),
          referralId
        );

        await writeUserAuditLog({
          actorId: auth.user.id,
          actorName: auth.user.fullName,
          actorRole: auth.user.role,
          action: `referral.${status}`,
          entityType: "referral",
          entityId: referralId,
          summary: `Referral ${referralId} marked ${status} (reward: ${rewardStatus}).`,
        });

        return NextResponse.json({ success: true, status });
      } catch (err) {
        if (isMissingSchemaError(err)) {
          return NextResponse.json({ success: false, pendingMigration: true, error: "Referrals table pending migration." }, { status: 503 });
        }
        throw err;
      }
    }

    return NextResponse.json({ success: false, error: "Invalid oversight action." }, { status: 400 });
  } catch (error) {
    console.error("POST /api/admin/marketplace/oversight error:", error);
    return NextResponse.json({ success: false, error: "Failed to process oversight action." }, { status: 500 });
  }
}
