import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
} from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/talent-pools
 * Returns private talent pools and their saved members for the owning company ONLY.
 */
export async function GET() {
  const auth = await requireUserSession("company");
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const pools = (await db.prepare(`
      SELECT * FROM company_talent_pools
      WHERE company_user_id = ?
      ORDER BY updated_at DESC
    `).all(auth.session.userId)) as any[];

    const members = (await db.prepare(`
      SELECT m.*, u.full_name, u.avatar_url, u.is_verified,
             t.headline, t.hourly_rate, t.skills, t.availability, t.years_experience
      FROM company_talent_pool_members m
      JOIN company_talent_pools p ON m.pool_id = p.id
      JOIN user_profiles u ON m.talent_user_id = u.id
      LEFT JOIN talent_profiles t ON t.user_id = u.id
      WHERE p.company_user_id = ?
      ORDER BY m.created_at DESC
    `).all(auth.session.userId)) as any[];

    const enrichedPools = pools.map((pool) => ({
      ...pool,
      members: members.filter((m) => m.pool_id === pool.id),
    }));

    return NextResponse.json({ success: true, pools: enrichedPools });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("pools", "Private talent pools");
    console.error("GET /api/user/talent-pools error:", err);
    return NextResponse.json({ success: false, error: "Failed to load talent pools." }, { status: 500 });
  }
}

/**
 * POST /api/user/talent-pools
 * - { action: "create_pool", name, description, category }
 * - { action: "add_member", poolId, talentUserId, notes }
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession("company");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { action = "create_pool" } = body;
    const db = getDb();

    if (action === "create_pool") {
      const { name, description = "", category = "General" } = body;
      if (!name || String(name).trim().length < 2) {
        return NextResponse.json({ success: false, error: "Pool name is required." }, { status: 400 });
      }
      try {
        const poolId = crypto.randomUUID();
        await db.prepare(`
          INSERT INTO company_talent_pools (id, company_user_id, name, description, category, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, NOW(), NOW())
        `).run(poolId, auth.session.userId, String(name).trim(), String(description).trim(), String(category).trim());
        return NextResponse.json({ success: true, poolId, message: "Talent pool created." }, { status: 201 });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Talent pools");
        throw err;
      }
    }

    if (action === "add_member") {
      const { poolId, talentUserId, notes = "" } = body;
      if (!poolId || !talentUserId) {
        return NextResponse.json({ success: false, error: "poolId and talentUserId are required." }, { status: 400 });
      }
      try {
        const pool = (await db
          .prepare("SELECT company_user_id FROM company_talent_pools WHERE id = ?")
          .get(poolId)) as { company_user_id: string } | undefined;

        if (!pool || pool.company_user_id !== auth.session.userId) {
          return NextResponse.json({ success: false, error: "Pool not found or unauthorized." }, { status: 403 });
        }

        await db.prepare(`
          INSERT INTO company_talent_pool_members (id, pool_id, talent_user_id, notes, added_by, created_at)
          VALUES (?, ?, ?, ?, ?, NOW())
          ON CONFLICT (pool_id, talent_user_id) DO UPDATE SET notes = EXCLUDED.notes
        `).run(crypto.randomUUID(), poolId, talentUserId, String(notes).trim(), auth.session.userId);

        return NextResponse.json({ success: true, message: "Talent saved to private pool." }, { status: 201 });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Talent pools");
        throw err;
      }
    }

    return NextResponse.json({ success: false, error: "Invalid talent pool action." }, { status: 400 });
  } catch (error) {
    console.error("POST /api/user/talent-pools error:", error);
    return NextResponse.json({ success: false, error: "Failed to process talent pool action." }, { status: 500 });
  }
}

/**
 * DELETE /api/user/talent-pools?poolId=...&talentUserId=...
 * Removes a member from a pool or deletes an entire private pool.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireUserSession("company");
  if ("errorResponse" in auth) return auth.errorResponse;

  const { searchParams } = new URL(req.url);
  const poolId = searchParams.get("poolId");
  const talentUserId = searchParams.get("talentUserId");
  if (!poolId) {
    return NextResponse.json({ success: false, error: "poolId is required." }, { status: 400 });
  }

  const db = getDb();
  try {
    const pool = (await db
      .prepare("SELECT company_user_id FROM company_talent_pools WHERE id = ?")
      .get(poolId)) as { company_user_id: string } | undefined;

    if (!pool || pool.company_user_id !== auth.session.userId) {
      return NextResponse.json({ success: false, error: "Pool not found or unauthorized." }, { status: 403 });
    }

    if (talentUserId) {
      await db.prepare("DELETE FROM company_talent_pool_members WHERE pool_id = ? AND talent_user_id = ?").run(poolId, talentUserId);
      return NextResponse.json({ success: true, message: "Member removed from pool." });
    }

    await db.prepare("DELETE FROM company_talent_pools WHERE id = ? AND company_user_id = ?").run(poolId, auth.session.userId);
    return NextResponse.json({ success: true, message: "Talent pool deleted." });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Talent pools");
    console.error("DELETE /api/user/talent-pools error:", err);
    return NextResponse.json({ success: false, error: "Failed to delete from talent pool." }, { status: 500 });
  }
}
