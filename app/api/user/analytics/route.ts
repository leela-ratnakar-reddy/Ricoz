import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/admin/db";
import { requireUserSession } from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/analytics?range=30d
 * Computes real PostgreSQL performance insights strictly from actual records
 * for Talent or Company roles. Never inserts fabricated metrics.
 */
export async function GET(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const range = new URL(req.url).searchParams.get("range") || "30d";
  const db = getDb();

  let intervalSql = "";
  if (range === "7d") intervalSql = "AND created_at >= NOW() - INTERVAL '7 days'";
  else if (range === "30d") intervalSql = "AND created_at >= NOW() - INTERVAL '30 days'";
  else if (range === "90d") intervalSql = "AND created_at >= NOW() - INTERVAL '90 days'";

  try {
    if (auth.session.accountType === "talent") {
      let profileViews = 0;
      let portfolioEngagement = 0;
      let activeProjects = 0;
      let completedProjects = 0;
      let verifiedEarnings = 0;
      let averageRating: number | null = null;
      let reviewCount = 0;

      try {
        const tp = (await db
          .prepare("SELECT profile_views FROM talent_profiles WHERE user_id = ?")
          .get(auth.session.userId)) as { profile_views?: number } | undefined;
        profileViews = Number(tp?.profile_views || 0);
      } catch {}

      try {
        const port = (await db
          .prepare("SELECT COALESCE(SUM(view_count), 0)::int as views FROM talent_portfolio_items WHERE talent_user_id = ?")
          .get(auth.session.userId)) as { views?: number } | undefined;
        portfolioEngagement = Number(port?.views || 0);
      } catch {}

      const appsRow = (await db.prepare(`
        SELECT
          COUNT(*)::int as total_apps,
          COUNT(*) FILTER (WHERE status = 'accepted')::int as accepted_apps,
          COUNT(*) FILTER (WHERE status IN ('submitted', 'under_review', 'shortlisted', 'interview', 'pending'))::int as active_apps
        FROM project_applications
        WHERE talent_user_id = ? ${intervalSql}
      `).get(auth.session.userId)) as any;

      try {
        const projRow = (await db.prepare(`
          SELECT
            COUNT(*) FILTER (WHERE status IN ('active', 'under_review', 'pending', 'on_hold'))::int as active_cnt,
            COUNT(*) FILTER (WHERE status = 'completed')::int as completed_cnt
          FROM marketplace_projects
          WHERE talent_user_id = ? ${intervalSql}
        `).get(auth.session.userId)) as any;
        activeProjects = Number(projRow?.active_cnt || 0);
        completedProjects = Number(projRow?.completed_cnt || 0);

        const earnRow = (await db.prepare(`
          SELECT COALESCE(SUM(total_amount), 0)::numeric as paid_sum
          FROM marketplace_invoices
          WHERE talent_user_id = ? AND status = 'paid' ${intervalSql}
        `).get(auth.session.userId)) as any;
        verifiedEarnings = Number(earnRow?.paid_sum || 0);

        const revRow = (await db.prepare(`
          SELECT ROUND(AVG(overall_rating)::numeric, 2) as avg_rating, COUNT(*)::int as cnt
          FROM marketplace_reviews
          WHERE reviewee_id = ? AND moderation_status = 'published'
        `).get(auth.session.userId)) as any;
        reviewCount = Number(revRow?.cnt || 0);
        averageRating = reviewCount > 0 && revRow?.avg_rating ? Number(revRow.avg_rating) : null;
      } catch {}

      const totalApps = Number(appsRow?.total_apps || 0);
      const acceptedApps = Number(appsRow?.accepted_apps || 0);
      const acceptanceRate = totalApps > 0 ? Math.round((acceptedApps / totalApps) * 100) : null;

      return NextResponse.json({
        success: true,
        role: "talent",
        range,
        timezone: "UTC",
        metrics: {
          profileViews,
          portfolioEngagement,
          applicationsSubmitted: totalApps,
          activeApplications: Number(appsRow?.active_apps || 0),
          acceptedProposals: acceptedApps,
          proposalAcceptanceRate: acceptanceRate,
          activeProjects,
          completedProjects,
          verifiedEarnings,
          averageRating,
          reviewCount,
        },
      });
    }

    // COMPANY ANALYTICS
    const oppRow = (await db.prepare(`
      SELECT
        COUNT(*)::int as total_opps,
        COUNT(*) FILTER (WHERE status IN ('Active', 'Discovery', 'Matching', 'Published'))::int as open_opps
      FROM client_projects
      WHERE company_user_id = ? ${intervalSql}
    `).get(auth.session.userId)) as any;

    const appRow = (await db.prepare(`
      SELECT
        COUNT(*)::int as total_received,
        COUNT(*) FILTER (WHERE a.status IN ('shortlisted', 'interview', 'accepted'))::int as qualified_cnt,
        COUNT(*) FILTER (WHERE a.status = 'accepted')::int as accepted_cnt
      FROM project_applications a
      JOIN client_projects p ON a.project_id = p.id
      WHERE p.company_user_id = ?
    `).get(auth.session.userId)) as any;

    let activeProjects = 0;
    let completedProjects = 0;
    let verifiedSpend = 0;

    try {
      const wsRow = (await db.prepare(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('active', 'under_review', 'pending', 'on_hold'))::int as active_cnt,
          COUNT(*) FILTER (WHERE status = 'completed')::int as completed_cnt
        FROM marketplace_projects
        WHERE company_user_id = ? ${intervalSql}
      `).get(auth.session.userId)) as any;
      activeProjects = Number(wsRow?.active_cnt || 0);
      completedProjects = Number(wsRow?.completed_cnt || 0);

      const spendRow = (await db.prepare(`
        SELECT COALESCE(SUM(total_amount), 0)::numeric as paid_sum
        FROM marketplace_invoices
        WHERE company_user_id = ? AND status = 'paid' ${intervalSql}
      `).get(auth.session.userId)) as any;
      verifiedSpend = Number(spendRow?.paid_sum || 0);
    } catch {}

    const totalApps = Number(appRow?.total_received || 0);
    const acceptedApps = Number(appRow?.accepted_cnt || 0);

    return NextResponse.json({
      success: true,
      role: "company",
      range,
      timezone: "UTC",
      metrics: {
        publishedOpportunities: Number(oppRow?.total_opps || 0),
        openOpportunities: Number(oppRow?.open_opps || 0),
        applicationsReceived: totalApps,
        qualifiedCandidates: Number(appRow?.qualified_cnt || 0),
        proposalAcceptanceRate: totalApps > 0 ? Math.round((acceptedApps / totalApps) * 100) : null,
        activeProjects,
        completedProjects,
        verifiedSpend,
      },
    });
  } catch (error) {
    console.error("GET /api/user/analytics error:", error);
    return NextResponse.json({ success: false, error: "Failed to calculate analytics." }, { status: 500 });
  }
}
