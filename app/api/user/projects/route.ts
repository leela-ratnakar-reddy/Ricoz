import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, parsePagination, safeJsonParse } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/projects
 * Retrieves opportunities/projects with optional search & filters:
 * - Company accounts: opportunities owned by the company (all statuses).
 * - Talent accounts: discoverable opportunities (status IN ('Matching', 'Active', 'Discovery', 'Published')).
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const db = getDb();
    const { searchParams } = new URL(req.url);
    const { page, limit, offset } = parsePagination(searchParams, 20, 50);
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const statusFilter = (searchParams.get("status") || "").trim().toLowerCase();
    const arrangementFilter = (searchParams.get("arrangement") || "").trim().toLowerCase();
    const industryFilter = (searchParams.get("industry") || "").trim().toLowerCase();
    const skillFilter = (searchParams.get("skill") || "").trim().toLowerCase();

    try {
      let rows: any[] = [];
      if (session.accountType === "company") {
        rows = (await db.prepare(`
          SELECT p.*,
                 (SELECT COUNT(*)::int FROM project_applications a WHERE a.project_id = p.id) as applicant_count
          FROM client_projects p
          WHERE p.company_user_id = ?
          ORDER BY p.created_at DESC
        `).all(session.userId)) as any[];
      } else {
        rows = (await db.prepare(`
          SELECT p.*,
                 cp.verification_status as company_verification_status,
                 cp.website_url as company_website,
                 cp.industry as company_industry,
                 (SELECT COUNT(*)::int FROM project_applications a WHERE a.project_id = p.id) as applicant_count
          FROM client_projects p
          LEFT JOIN company_profiles cp ON cp.user_id = p.company_user_id
          WHERE p.status IN ('Matching', 'Active', 'Discovery', 'Published')
          ORDER BY p.created_at DESC
        `).all()) as any[];
      }

      const filtered = rows.filter((row) => {
        if (statusFilter && statusFilter !== "all" && String(row.status || "").toLowerCase() !== statusFilter) {
          return false;
        }
        if (arrangementFilter && String(row.work_arrangement || "remote").toLowerCase() !== arrangementFilter) {
          return false;
        }
        if (industryFilter && !String(row.industry || "").toLowerCase().includes(industryFilter)) {
          return false;
        }
        if (skillFilter) {
          const skills = [
            ...safeJsonParse<string[]>(row.required_skills, []),
            ...safeJsonParse<string[]>(row.required_services, []),
          ];
          if (!skills.some((s) => s.toLowerCase().includes(skillFilter))) return false;
        }
        if (q) {
          const text = `${row.title} ${row.company_name} ${row.industry} ${row.project_brief} ${row.description || ""}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });

      const total = filtered.length;
      const paginated = filtered.slice(offset, offset + limit);

      return NextResponse.json({
        success: true,
        projects: paginated,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (dbErr: any) {
      if (isMissingSchemaError(dbErr)) {
        // Fallback query without V5 join columns if migration 004 hasn't run yet
        try {
          const fallbackRows = session.accountType === "company"
            ? ((await db.prepare(`SELECT * FROM client_projects WHERE company_user_id = ? ORDER BY created_at DESC`).all(session.userId)) as any[])
            : ((await db.prepare(`SELECT * FROM client_projects WHERE status IN ('Matching', 'Active', 'Discovery', 'Published') ORDER BY created_at DESC`).all()) as any[]);
          return NextResponse.json({ success: true, projects: fallbackRows });
        } catch {
          return NextResponse.json({ success: true, projects: [], pendingMigration: true });
        }
      }
      throw dbErr;
    }
  } catch (error: any) {
    console.error("GET /api/user/projects error:", error);
    return NextResponse.json({ success: false, error: "Failed to retrieve projects." }, { status: 500 });
  }
}

/**
 * POST /api/user/projects
 * Creates a new opportunity / client project brief (supports both Draft and Active/Published).
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    if (session.accountType !== "company") {
      return NextResponse.json(
        { success: false, error: "Only enterprise company accounts can create project briefs." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      title,
      companyName,
      industry = "Technology",
      status = "Discovery",
      timeline = "8-10 weeks",
      startDate = "Within 2 weeks",
      budgetRange = "$60,000 - $90,000",
      budgetTier = "$$$$",
      rebrandingGoals = [],
      targetAudience = "",
      brandPersonality = [],
      requiredServices = [],
      preferredStyles = [],
      availabilityRequirement = "Immediate",
      projectBrief = "",
      // V5.0 extended fields
      description = "",
      requiredSkills = [],
      preferredSkills = [],
      experienceLevel = "senior",
      budgetType = "fixed",
      minBudget = null,
      maxBudget = null,
      duration = "",
      deadline = null,
      workArrangement = "remote",
      openings = 1,
      category = "Design & Brand",
      requiredDeliverables = [],
      screeningQuestions = [],
    } = body;

    if (!title || typeof title !== "string" || title.trim().length < 3) {
      return NextResponse.json({ success: false, error: "Project title must be at least 3 characters." }, { status: 400 });
    }

    const db = getDb();
    const projectId = crypto.randomUUID();
    const now = new Date().toISOString();

    const newProject = {
      id: projectId,
      company_user_id: session.userId,
      title: title.trim(),
      company_name: (companyName || session.fullName || "Enterprise Client").trim(),
      industry: String(industry).trim(),
      status: String(status).trim(),
      timeline: String(timeline).trim(),
      start_date: String(startDate).trim(),
      budget_range: String(budgetRange).trim(),
      budget_tier: String(budgetTier).trim(),
      rebranding_goals: rebrandingGoals,
      target_audience: String(targetAudience).trim(),
      brand_personality: brandPersonality,
      required_services: requiredServices,
      preferred_styles: preferredStyles,
      availability_requirement: String(availabilityRequirement).trim(),
      project_brief: String(projectBrief || description).trim(),
      description: String(description || projectBrief).trim(),
      required_skills: requiredSkills,
      preferred_skills: preferredSkills,
      experience_level: String(experienceLevel),
      budget_type: budgetType === "hourly" ? "hourly" : "fixed",
      min_budget: minBudget !== null ? Number(minBudget) : null,
      max_budget: maxBudget !== null ? Number(maxBudget) : null,
      duration: String(duration || timeline).trim(),
      deadline,
      work_arrangement: ["remote", "hybrid", "onsite"].includes(workArrangement) ? workArrangement : "remote",
      openings: Math.max(1, Number(openings) || 1),
      category: String(category).trim(),
      required_deliverables: requiredDeliverables,
      screening_questions: screeningQuestions,
      created_at: now,
      updated_at: now,
    };

    try {
      await db.prepare(`
        INSERT INTO client_projects (
          id, company_user_id, title, company_name, industry, status,
          timeline, start_date, budget_range, budget_tier, rebranding_goals,
          target_audience, brand_personality, required_services, preferred_styles,
          availability_requirement, project_brief,
          description, required_skills, preferred_skills, experience_level, budget_type,
          min_budget, max_budget, duration, deadline, work_arrangement, openings,
          category, required_deliverables, screening_questions,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?,
          ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, NOW(), NOW()
        )
      `).run(
        newProject.id,
        newProject.company_user_id,
        newProject.title,
        newProject.company_name,
        newProject.industry,
        newProject.status,
        newProject.timeline,
        newProject.start_date,
        newProject.budget_range,
        newProject.budget_tier,
        JSON.stringify(newProject.rebranding_goals),
        newProject.target_audience,
        JSON.stringify(newProject.brand_personality),
        JSON.stringify(newProject.required_services),
        JSON.stringify(newProject.preferred_styles),
        newProject.availability_requirement,
        newProject.project_brief,
        newProject.description,
        JSON.stringify(newProject.required_skills),
        JSON.stringify(newProject.preferred_skills),
        newProject.experience_level,
        newProject.budget_type,
        newProject.min_budget,
        newProject.max_budget,
        newProject.duration,
        newProject.deadline,
        newProject.work_arrangement,
        newProject.openings,
        newProject.category,
        JSON.stringify(newProject.required_deliverables),
        JSON.stringify(newProject.screening_questions)
      );
    } catch (insertErr: any) {
      if (isMissingSchemaError(insertErr)) {
        // Fallback insert using existing V4 columns only
        await db.prepare(`
          INSERT INTO client_projects (
            id, company_user_id, title, company_name, industry, status,
            timeline, start_date, budget_range, budget_tier, rebranding_goals,
            target_audience, brand_personality, required_services, preferred_styles,
            availability_requirement, project_brief, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, NOW(), NOW())
        `).run(
          newProject.id,
          newProject.company_user_id,
          newProject.title,
          newProject.company_name,
          newProject.industry,
          newProject.status,
          newProject.timeline,
          newProject.start_date,
          newProject.budget_range,
          newProject.budget_tier,
          JSON.stringify(newProject.rebranding_goals),
          newProject.target_audience,
          JSON.stringify(newProject.brand_personality),
          JSON.stringify(newProject.required_services),
          JSON.stringify(newProject.preferred_styles),
          newProject.availability_requirement,
          newProject.project_brief
        );
      } else {
        throw insertErr;
      }
    }

    // Notify operations team on published opportunities (not drafts)
    if (String(newProject.status).toLowerCase() !== "draft") {
      try {
        const adminLead = (await db
          .prepare("SELECT id FROM admin_users WHERE role IN ('super_admin', 'ops_admin') AND status = 'active' LIMIT 1")
          .get()) as { id: string } | undefined;

        if (adminLead) {
          await dispatchNotification({
            userId: adminLead.id,
            title: "New Enterprise Mandate Published",
            message: `${newProject.company_name} published opportunity: "${newProject.title}"`,
            type: "opportunity",
            link: "/admin/opportunities",
          });
        }
      } catch {
        // Non-blocking
      }
    }

    return NextResponse.json(
      {
        success: true,
        project: newProject,
        message: String(newProject.status).toLowerCase() === "draft" ? "Draft saved." : "Opportunity published successfully.",
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/user/projects error:", error);
    return NextResponse.json({ success: false, error: "Failed to create project mandate." }, { status: 500 });
  }
}
