import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError } from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/projects/[id]
 * Retrieves opportunity details (and company info for talent).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const { id } = await params;
    const db = getDb();

    try {
      const project = (await db.prepare(`SELECT * FROM client_projects WHERE id = ?`).get(id)) as any;
      if (!project) {
        return NextResponse.json({ success: false, error: "Opportunity not found." }, { status: 404 });
      }

      // Include public company info
      let companyInfo: any = null;
      try {
        companyInfo = await db.prepare(`
          SELECT company_name, industry, company_size, website_url, billing_country
          FROM company_profiles WHERE user_id = ?
        `).get(project.company_user_id);
      } catch {}

      return NextResponse.json({
        success: true,
        project: {
          ...project,
          companyDetails: companyInfo,
        },
      });
    } catch (dbErr: any) {
      if (isMissingSchemaError(dbErr)) {
        return NextResponse.json({ success: false, error: "Opportunity pending migration.", pendingMigration: true }, { status: 404 });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("GET /api/user/projects/[id] error:", error);
    return NextResponse.json({ success: false, error: "Failed to retrieve opportunity." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/projects/[id]
 * Updates opportunity details or transitions status (publish, pause, reopen, close).
 * Strictly enforced: only owning company can edit.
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

    const existing = (await db
      .prepare("SELECT company_user_id, status FROM client_projects WHERE id = ?")
      .get(id)) as { company_user_id: string; status: string } | undefined;

    if (!existing) {
      return NextResponse.json({ success: false, error: "Opportunity not found." }, { status: 404 });
    }
    if (existing.company_user_id !== session.userId) {
      return NextResponse.json({ success: false, error: "Unauthorized: You do not own this opportunity." }, { status: 403 });
    }

    const updates: string[] = [];
    const values: unknown[] = [];

    if (body.title !== undefined) {
      updates.push("title = ?");
      values.push(String(body.title).trim());
    }
    if (body.status !== undefined) {
      const allowedStatuses = ["Draft", "Discovery", "Matching", "Active", "Paused", "Closed"];
      const normalized = allowedStatuses.find((s) => s.toLowerCase() === String(body.status).toLowerCase());
      if (!normalized) {
        return NextResponse.json({ success: false, error: "Invalid opportunity status." }, { status: 400 });
      }
      updates.push("status = ?");
      values.push(normalized);
    }
    if (body.timeline !== undefined) {
      updates.push("timeline = ?");
      values.push(String(body.timeline).trim());
    }
    if (body.budgetRange !== undefined) {
      updates.push("budget_range = ?");
      values.push(String(body.budgetRange).trim());
    }
    if (body.projectBrief !== undefined) {
      updates.push("project_brief = ?");
      values.push(String(body.projectBrief).trim());
    }

    // Extended V5 fields (only applied if provided)
    const extendedUpdates: Array<{ col: string; val: unknown; jsonb?: boolean }> = [];
    if (body.description !== undefined) extendedUpdates.push({ col: "description", val: String(body.description).trim() });
    if (body.requiredSkills !== undefined) extendedUpdates.push({ col: "required_skills", val: JSON.stringify(body.requiredSkills), jsonb: true });
    if (body.preferredSkills !== undefined) extendedUpdates.push({ col: "preferred_skills", val: JSON.stringify(body.preferredSkills), jsonb: true });
    if (body.workArrangement !== undefined) extendedUpdates.push({ col: "work_arrangement", val: String(body.workArrangement) });
    if (body.openings !== undefined) extendedUpdates.push({ col: "openings", val: Math.max(1, Number(body.openings) || 1) });
    if (body.category !== undefined) extendedUpdates.push({ col: "category", val: String(body.category) });

    if (updates.length > 0) {
      await db.prepare(`UPDATE client_projects SET ${updates.join(", ")}, updated_at = NOW() WHERE id = ?`).run(...values, id);
    }

    if (extendedUpdates.length > 0) {
      try {
        const setClause = extendedUpdates.map((u) => (u.jsonb ? `${u.col} = ?::jsonb` : `${u.col} = ?`)).join(", ");
        await db
          .prepare(`UPDATE client_projects SET ${setClause}, updated_at = NOW() WHERE id = ?`)
          .run(...extendedUpdates.map((u) => u.val), id);
      } catch (err) {
        if (!isMissingSchemaError(err)) throw err;
      }
    }

    return NextResponse.json({ success: true, message: "Opportunity updated successfully." });
  } catch (error) {
    console.error("PATCH /api/user/projects/[id] error:", error);
    return NextResponse.json({ success: false, error: "Failed to update opportunity." }, { status: 500 });
  }
}

/**
 * DELETE /api/user/projects/[id]
 * Deletes draft opportunities with zero applications, or closes active opportunities.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const { id } = await params;
    const db = getDb();

    const existing = (await db
      .prepare("SELECT company_user_id, status FROM client_projects WHERE id = ?")
      .get(id)) as { company_user_id: string; status: string } | undefined;

    if (!existing) {
      return NextResponse.json({ success: false, error: "Opportunity not found." }, { status: 404 });
    }
    if (existing.company_user_id !== session.userId) {
      return NextResponse.json({ success: false, error: "Unauthorized: You do not own this opportunity." }, { status: 403 });
    }

    const appCountRow = (await db
      .prepare("SELECT COUNT(*)::int as cnt FROM project_applications WHERE project_id = ?")
      .get(id)) as { cnt: number } | undefined;

    if (String(existing.status).toLowerCase() === "draft" && (appCountRow?.cnt || 0) === 0) {
      await db.prepare("DELETE FROM client_projects WHERE id = ?").run(id);
      return NextResponse.json({ success: true, message: "Draft opportunity deleted." });
    }

    await db.prepare(`UPDATE client_projects SET status = 'Closed', updated_at = NOW() WHERE id = ?`).run(id);
    return NextResponse.json({ success: true, message: "Opportunity closed." });
  } catch (error) {
    console.error("DELETE /api/user/projects/[id] error:", error);
    return NextResponse.json({ success: false, error: "Failed to delete/close opportunity." }, { status: 500 });
  }
}
