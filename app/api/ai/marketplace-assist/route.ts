import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/admin/db";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { requireUserSession, safeJsonParse } from "@/lib/marketplace/dbHelper";
import {
  evaluateTalentMatches,
  generateOpportunityBriefDraft,
  generateProposalDraft,
  TalentMatchCandidate,
} from "@/lib/marketplace/matching";
import { getCanonicalTalentProfiles } from "@/lib/talentData";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/marketplace-assist
 * Authenticated marketplace AI service:
 * - match_talent (Company): ranks live DB + curated talent using explainable matching rules.
 * - recommend_opportunities (Talent): recommends matching open opportunities to talent.
 * - draft_proposal (Talent): drafts an editable proposal from real profile + opportunity.
 * - generate_opportunity_brief (Company): turns rough project idea into structured brief.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const clientIp = getClientIp(req);
  const rate = await checkRateLimit("marketplace_ai_assist", clientIp, 25, 60);
  if (!rate.success) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rate.resetInSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rate.resetInSeconds) } }
    );
  }

  try {
    const body = await req.json();
    const { action } = body;
    const db = getDb();

    // 1. COMPANY -> TALENT MATCHING (Module 13)
    if (action === "match_talent") {
      if (auth.session.accountType !== "company") {
        return NextResponse.json({ success: false, error: "Only company accounts can request talent matching." }, { status: 403 });
      }
      const requiredSkills: string[] = Array.isArray(body.requiredSkills) ? body.requiredSkills : [];
      const preferredExperienceYears = Number(body.preferredExperienceYears || 5);
      const maxHourlyBudget = body.maxHourlyBudget ? Number(body.maxHourlyBudget) : undefined;

      // Load live registered talents
      let dbCandidates: TalentMatchCandidate[] = [];
      try {
        const rows = (await db.prepare(`
          SELECT u.id, u.full_name, u.is_verified, t.headline, t.skills, t.years_experience, t.hourly_rate, t.availability
          FROM user_profiles u
          JOIN talent_profiles t ON u.id = t.user_id
          WHERE u.account_type = 'talent' AND u.status = 'active'
          LIMIT 100
        `).all()) as any[];

        dbCandidates = rows.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          headline: r.headline || "Creative Specialist",
          skills: safeJsonParse<string[]>(r.skills, []),
          yearsExperience: Number(r.years_experience || 0),
          hourlyRate: r.hourly_rate || "",
          availability: r.availability || "Available",
          isVerified: Boolean(r.is_verified),
          portfolioCount: 0,
        }));
      } catch {
        // Fallback cleanly
      }

      const curatedCandidates: TalentMatchCandidate[] = getCanonicalTalentProfiles().map((t) => ({
        id: t.id,
        fullName: t.name,
        headline: t.role,
        skills: t.skills || [],
        yearsExperience: t.experience,
        hourlyRate: t.hourlyRate || "",
        availability: t.availability,
        isVerified: Boolean(t.isCurated),
        portfolioCount: t.portfolio?.length || 0,
      }));

      const allCandidates = [...dbCandidates, ...curatedCandidates];
      const matches = evaluateTalentMatches({
        requiredSkills,
        preferredExperienceYears,
        maxHourlyBudget,
        candidates: allCandidates,
      }).slice(0, 12);

      const candidateMap = new Map(allCandidates.map((c) => [c.id, c]));
      const enriched = matches.map((m) => ({
        ...m,
        talent: candidateMap.get(m.talentId),
      }));

      return NextResponse.json({
        success: true,
        matches: enriched,
        criteriaNotice: "Scores calculated transparently from skill overlap, experience, availability, budget compatibility, and verification status.",
      });
    }

    // 2. TALENT -> OPPORTUNITY RECOMMENDATIONS (Module 13 reuse)
    if (action === "recommend_opportunities") {
      if (auth.session.accountType !== "talent") {
        return NextResponse.json({ success: false, error: "Only talent accounts can request opportunity recommendations." }, { status: 403 });
      }
      const talentRow = (await db
        .prepare("SELECT skills, years_experience, availability FROM talent_profiles WHERE user_id = ?")
        .get(auth.session.userId)) as any;

      const mySkills = safeJsonParse<string[]>(talentRow?.skills, []).map((s) => s.toLowerCase());

      const projects = (await db.prepare(`
        SELECT * FROM client_projects
        WHERE status IN ('Discovery', 'Matching', 'Active', 'Published')
        ORDER BY created_at DESC LIMIT 50
      `).all()) as any[];

      const ranked = projects.map((p) => {
        const reqServices = [
          ...safeJsonParse<string[]>(p.required_services, []),
          ...safeJsonParse<string[]>(p.required_skills, []),
        ];
        const matchingSkills = reqServices.filter((s) =>
          mySkills.some((ms) => ms.includes(s.toLowerCase()) || s.toLowerCase().includes(ms))
        );
        const score = reqServices.length > 0
          ? Math.min(98, 40 + Math.round((matchingSkills.length / reqServices.length) * 55))
          : 60;

        return {
          opportunityId: p.id,
          title: p.title,
          companyName: p.company_name,
          industry: p.industry,
          budgetRange: p.budget_range,
          matchScore: score,
          matchingSkills,
          explanation:
            matchingSkills.length > 0
              ? `Matches ${matchingSkills.length} of your verified profile skills (${matchingSkills.join(", ")}).`
              : `Aligned with industry "${p.industry}" and active opportunity pool.`,
        };
      }).sort((a, b) => b.matchScore - a.matchScore);

      return NextResponse.json({ success: true, recommendations: ranked.slice(0, 10) });
    }

    // 3. AI PROPOSAL ASSISTANT (Module 14)
    if (action === "draft_proposal") {
      if (auth.session.accountType !== "talent") {
        return NextResponse.json({ success: false, error: "Only talent accounts can use the proposal assistant." }, { status: 403 });
      }
      const { projectId, proposedBudget, deliveryTime } = body;
      if (!projectId) {
        return NextResponse.json({ success: false, error: "projectId is required." }, { status: 400 });
      }

      const proj = (await db.prepare("SELECT * FROM client_projects WHERE id = ?").get(projectId)) as any;
      if (!proj) {
        return NextResponse.json({ success: false, error: "Opportunity not found." }, { status: 404 });
      }

      const talentRow = (await db
        .prepare("SELECT headline, skills, years_experience FROM talent_profiles WHERE user_id = ?")
        .get(auth.session.userId)) as any;

      let portfolioTitles: string[] = [];
      try {
        const ports = (await db
          .prepare("SELECT title FROM talent_portfolio_items WHERE talent_user_id = ? LIMIT 5")
          .all(auth.session.userId)) as Array<{ title: string }>;
        portfolioTitles = ports.map((p) => p.title);
      } catch {
        // Pending migration
      }

      const draft = await generateProposalDraft({
        opportunityTitle: proj.title,
        opportunityDescription: proj.description || proj.project_brief || proj.title,
        requiredSkills: [
          ...safeJsonParse<string[]>(proj.required_skills, []),
          ...safeJsonParse<string[]>(proj.required_services, []),
        ],
        budgetRange: proj.budget_range || "",
        talentName: auth.session.fullName,
        talentHeadline: talentRow?.headline || "",
        talentSkills: safeJsonParse<string[]>(talentRow?.skills, []),
        yearsExperience: Number(talentRow?.years_experience || 0),
        portfolioTitles,
        proposedBudget,
        deliveryTime,
      });

      return NextResponse.json({ success: true, draft });
    }

    // 4. AI OPPORTUNITY BRIEF GENERATOR (Module 15)
    if (action === "generate_opportunity_brief") {
      if (auth.session.accountType !== "company") {
        return NextResponse.json({ success: false, error: "Only company accounts can generate opportunity briefs." }, { status: 403 });
      }
      const { roughIdea, requiredSkills = [], expectedResults = "", duration = "" } = body;
      if (!roughIdea || String(roughIdea).trim().length < 8) {
        return NextResponse.json({ success: false, error: "Please provide a rough project idea (8+ chars)." }, { status: 400 });
      }

      const draft = await generateOpportunityBriefDraft({
        roughIdea: String(roughIdea),
        requiredSkills: Array.isArray(requiredSkills) ? requiredSkills : [],
        expectedResults: String(expectedResults),
        duration: String(duration),
      });

      return NextResponse.json({ success: true, draft });
    }

    return NextResponse.json({ success: false, error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    console.error("POST /api/ai/marketplace-assist error:", error);
    return NextResponse.json({ success: false, error: "Failed to run AI marketplace assistant." }, { status: 500 });
  }
}
