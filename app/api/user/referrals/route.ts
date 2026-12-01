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

function generateReferralCode(fullName: string): string {
  const prefix = (fullName || "KRF")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 4)
    .padEnd(3, "K");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${suffix}`;
}

/**
 * GET /api/user/referrals
 * Returns user's unique referral code (creating lazily if absent) and referral history.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    let codeRow = (await db
      .prepare("SELECT * FROM referral_codes WHERE user_id = ?")
      .get(auth.session.userId)) as any;

    if (!codeRow) {
      const code = generateReferralCode(auth.session.fullName);
      const id = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO referral_codes (id, user_id, code, reward_policy_note, created_at)
        VALUES (?, ?, ?, 'Pending approved KRAFTYN reward policy; monetary rewards require explicit admin approval.', NOW())
      `).run(id, auth.session.userId, code);
      codeRow = { id, user_id: auth.session.userId, code };
    }

    const referrals = (await db.prepare(`
      SELECT r.*, u.full_name as referred_name, u.account_type as referred_role
      FROM referrals r
      JOIN user_profiles u ON r.referred_user_id = u.id
      WHERE r.referrer_id = ?
      ORDER BY r.created_at DESC
    `).all(auth.session.userId)) as any[];

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://ricoz-six.vercel.app";

    return NextResponse.json({
      success: true,
      code: codeRow.code,
      referralLink: `${siteUrl}/signup?ref=${encodeURIComponent(codeRow.code)}`,
      referrals,
      policyNote:
        "Self-referrals and duplicate attributions are automatically blocked. Rewards require an approved administrative reward policy.",
    });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("referrals", "Referral tracking");
    console.error("GET /api/user/referrals error:", err);
    return NextResponse.json({ success: false, error: "Failed to load referral info." }, { status: 500 });
  }
}

/**
 * POST /api/user/referrals
 * Attributes a referral code to the newly registered current user, preventing self-referrals & duplicates.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { code } = await req.json();
    if (!code || typeof code !== "string") {
      return NextResponse.json({ success: false, error: "Referral code is required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const codeRow = (await db
        .prepare("SELECT user_id, code FROM referral_codes WHERE UPPER(code) = UPPER(?)")
        .get(code.trim())) as { user_id: string; code: string } | undefined;

      if (!codeRow) {
        return NextResponse.json({ success: false, error: "Invalid referral code." }, { status: 404 });
      }
      if (codeRow.user_id === auth.session.userId) {
        return NextResponse.json({ success: false, error: "Self-referrals are strictly prohibited." }, { status: 400 });
      }

      const alreadyAttributed = await db
        .prepare("SELECT id FROM referrals WHERE referred_user_id = ?")
        .get(auth.session.userId);
      if (alreadyAttributed) {
        return NextResponse.json({ success: false, error: "A referral attribution already exists for this account." }, { status: 409 });
      }

      const id = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO referrals (
          id, referrer_id, referred_user_id, referral_code, status, reward_status, reward_amount, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'pending', 'not_eligible', 0, NOW(), NOW())
      `).run(id, codeRow.user_id, auth.session.userId, codeRow.code);

      return NextResponse.json({ success: true, referralId: id, message: "Referral attributed successfully." }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Referral tracking");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/referrals error:", error);
    return NextResponse.json({ success: false, error: "Failed to record referral." }, { status: 500 });
  }
}
