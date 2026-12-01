import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/admin/db";
import { parsePagination, safeJsonParse } from "@/lib/marketplace/dbHelper";
import { getCanonicalTalentProfiles } from "@/lib/talentData";

export const dynamic = "force-dynamic";

function parseRate(rateStr: unknown): number | null {
  if (typeof rateStr === "number" && Number.isFinite(rateStr)) return rateStr;
  if (!rateStr) return null;
  const match = String(rateStr).replace(/,/g, "").match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
}

/**
 * GET /api/public/talent
 * Server-side talent discovery engine with multi-skill filtering, experience/budget/location,
 * verification status, earned ratings (no fabricated ratings), sorting, and pagination.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { page, limit, offset } = parsePagination(searchParams, 12, 48);

    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const skillsParam = (searchParams.get("skills") || "").trim();
    const requiredSkills = skillsParam
      ? skillsParam.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
      : [];
    const industry = (searchParams.get("industry") || "").trim().toLowerCase();
    const location = (searchParams.get("location") || "").trim().toLowerCase();
    const availability = (searchParams.get("availability") || "").trim().toLowerCase();
    const remote = (searchParams.get("remote") || "").trim().toLowerCase();
    const verifiedOnly = searchParams.get("verified") === "true";
    const portfolioOnly = searchParams.get("hasPortfolio") === "true";
    const minExp = Number(searchParams.get("minExp") || "0");
    const maxExp = Number(searchParams.get("maxExp") || "99");
    const minRate = Number(searchParams.get("minRate") || "0");
    const maxRate = Number(searchParams.get("maxRate") || "100000");
    const minRating = Number(searchParams.get("minRating") || "0");
    const sort = (searchParams.get("sort") || "relevant").trim();
    const includeDirectory = searchParams.get("includeDirectory") !== "false";

    const db = getDb();

    // 1. Query real registered talent accounts from InsForge PostgreSQL
    let dbTalents: any[] = [];
    try {
      const rows = (await db.prepare(`
        SELECT u.id, u.full_name, u.avatar_url, u.is_verified, u.created_at, u.updated_at,
               t.headline, t.bio, t.location, t.years_experience, t.hourly_rate, t.portfolio_url,
               t.skills, t.availability
        FROM user_profiles u
        JOIN talent_profiles t ON u.id = t.user_id
        WHERE u.account_type = 'talent' AND u.status = 'active'
        ORDER BY u.created_at DESC
        LIMIT 200
      `).all()) as any[];

      // Load real earned review aggregates (if marketplace_reviews table exists)
      const ratingsMap = new Map<string, { avg: number; count: number }>();
      try {
        const revRows = (await db.prepare(`
          SELECT reviewee_id, ROUND(AVG(overall_rating)::numeric, 2) as avg_rating, COUNT(*)::int as review_count
          FROM marketplace_reviews
          WHERE moderation_status = 'published'
          GROUP BY reviewee_id
        `).all()) as any[];
        for (const r of revRows) {
          ratingsMap.set(r.reviewee_id, { avg: Number(r.avg_rating), count: Number(r.review_count) });
        }
      } catch {
        // marketplace_reviews pending migration — leave ratings genuinely null/0
      }

      // Load portfolio counts (if talent_portfolio_items exists)
      const portfolioCountMap = new Map<string, number>();
      try {
        const portRows = (await db.prepare(`
          SELECT talent_user_id, COUNT(*)::int as cnt
          FROM talent_portfolio_items
          WHERE is_public = TRUE
          GROUP BY talent_user_id
        `).all()) as any[];
        for (const p of portRows) {
          portfolioCountMap.set(p.talent_user_id, Number(p.cnt));
        }
      } catch {
        // talent_portfolio_items pending migration
      }

      dbTalents = rows.map((r) => {
        const skills = safeJsonParse<string[]>(r.skills, []);
        const rateNum = parseRate(r.hourly_rate);
        const ratingInfo = ratingsMap.get(r.id);
        const portCount = portfolioCountMap.get(r.id) || (r.portfolio_url ? 1 : 0);

        const completenessFields = [
          Boolean(r.full_name),
          Boolean(r.headline),
          Boolean(r.bio),
          Boolean(r.location),
          skills.length > 0,
          Boolean(r.hourly_rate),
          Boolean(r.portfolio_url || portCount > 0),
        ];
        const completeness = Math.round(
          (completenessFields.filter(Boolean).length / completenessFields.length) * 100
        );

        return {
          id: r.id,
          source: "database",
          name: r.full_name,
          title: r.headline || "Creative Specialist",
          bio: r.bio || "",
          location: r.location || "Remote",
          experienceYears: Number(r.years_experience || 0),
          hourlyRate: r.hourly_rate || "",
          hourlyRateNum: rateNum,
          skills,
          specializations: [],
          industries: [],
          availability: r.availability || "Available",
          remotePreference: "remote",
          employmentType: "freelance",
          portfolioUrl: r.portfolio_url || null,
          portfolioCount: portCount,
          avatarUrl: r.avatar_url || null,
          isVerified: Boolean(r.is_verified),
          averageRating: ratingInfo ? ratingInfo.avg : null,
          reviewCount: ratingInfo ? ratingInfo.count : 0,
          profileCompleteness: completeness,
          lastActiveAt: r.updated_at || r.created_at,
          createdAt: r.created_at,
        };
      });
    } catch (err) {
      console.warn("DB talent query warning:", err);
    }

    // 2. Include curated directory profiles if requested (preserving existing KRAFTYN catalog)
    let directoryTalents: any[] = [];
    if (includeDirectory) {
      const canonical = getCanonicalTalentProfiles();
      directoryTalents = canonical.map((t) => {
        const rateNum = parseRate(t.hourlyRate || "");
        return {
          id: t.id,
          source: "curated_directory",
          name: t.name,
          title: t.role,
          bio: t.bio,
          location: t.location,
          experienceYears: t.experience,
          hourlyRate: t.hourlyRate || "",
          hourlyRateNum: rateNum,
          skills: t.skills || [],
          specializations: t.specializations || [],
          industries: t.industries || [],
          availability: t.availability || "Available",
          remotePreference: "remote",
          employmentType: "freelance",
          portfolioUrl: null,
          portfolioCount: t.portfolio?.length || 0,
          portfolioPreview: t.portfolio?.[0] || null,
          avatarUrl: t.profileImage || null,
          isVerified: Boolean(t.isCurated),
          averageRating: null, // Never fabricate ratings
          reviewCount: 0,
          profileCompleteness: 100,
          lastActiveAt: "2026-11-01T00:00:00Z",
          createdAt: "2026-10-01T00:00:00Z",
        };
      });
    }

    const merged = [...dbTalents, ...directoryTalents];

    // 3. Apply all multi-criteria filters accurately
    const filtered = merged.filter((item) => {
      if (q) {
        const haystack = [
          item.name,
          item.title,
          item.bio,
          item.location,
          ...item.skills,
          ...item.specializations,
          ...item.industries,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (requiredSkills.length > 0) {
        const lowerSkills = item.skills.map((s: string) => s.toLowerCase());
        const matchesAll = requiredSkills.every((reqS) =>
          lowerSkills.some((s: string) => s.includes(reqS) || reqS.includes(s))
        );
        if (!matchesAll) return false;
      }

      if (industry) {
        const matchInd =
          item.industries.some((i: string) => i.toLowerCase().includes(industry)) ||
          item.bio.toLowerCase().includes(industry);
        if (!matchInd) return false;
      }

      if (location && !item.location.toLowerCase().includes(location)) return false;
      if (availability && !item.availability.toLowerCase().includes(availability)) return false;
      if (remote && !item.remotePreference.toLowerCase().includes(remote)) return false;
      if (verifiedOnly && !item.isVerified) return false;
      if (portfolioOnly && item.portfolioCount === 0) return false;
      if (item.experienceYears < minExp || item.experienceYears > maxExp) return false;
      if (item.hourlyRateNum !== null) {
        if (item.hourlyRateNum < minRate || item.hourlyRateNum > maxRate) return false;
      }
      if (minRating > 0 && (item.averageRating === null || item.averageRating < minRating)) {
        return false;
      }

      return true;
    });

    // 4. Sort
    filtered.sort((a, b) => {
      switch (sort) {
        case "rating":
          return (b.averageRating || 0) - (a.averageRating || 0) || b.reviewCount - a.reviewCount;
        case "experience":
          return b.experienceYears - a.experienceYears;
        case "rate_asc":
          return (a.hourlyRateNum ?? 99999) - (b.hourlyRateNum ?? 99999);
        case "rate_desc":
          return (b.hourlyRateNum ?? 0) - (a.hourlyRateNum ?? 0);
        case "recent":
          return new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime();
        case "newest":
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "relevant":
        default:
          // Database registered & verified accounts prioritized alongside completeness
          if (a.source !== b.source) return a.source === "database" ? -1 : 1;
          return (b.isVerified ? 1 : 0) - (a.isVerified ? 1 : 0) || b.profileCompleteness - a.profileCompleteness;
      }
    });

    const total = filtered.length;
    const paginated = filtered.slice(offset, offset + limit);

    return NextResponse.json({
      success: true,
      talents: paginated,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    console.error("GET /api/public/talent error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to search talent directory." },
      { status: 500 }
    );
  }
}
