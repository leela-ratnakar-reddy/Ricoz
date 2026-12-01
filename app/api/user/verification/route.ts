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
 * GET /api/user/verification
 * Returns verification status and submitted verification history for current user.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const userRow = (await db
      .prepare("SELECT is_verified, status FROM user_profiles WHERE id = ?")
      .get(auth.session.userId)) as { is_verified: boolean; status: string } | undefined;

    let companyVerificationStatus: string | null = null;
    if (auth.session.accountType === "company") {
      try {
        const comp = (await db
          .prepare("SELECT verification_status FROM company_profiles WHERE user_id = ?")
          .get(auth.session.userId)) as { verification_status?: string } | undefined;
        companyVerificationStatus = comp?.verification_status || "unverified";
      } catch {
        companyVerificationStatus = "unverified";
      }
    }

    const requests = (await db
      .prepare("SELECT * FROM verification_requests WHERE user_id = ? ORDER BY created_at DESC")
      .all(auth.session.userId)) as any[];

    return NextResponse.json({
      success: true,
      emailAndProfileVerified: Boolean(userRow?.is_verified),
      accountStatus: userRow?.status || "active",
      companyBusinessVerificationStatus: companyVerificationStatus,
      requests,
      externalIdentityProviderConfigured: Boolean(process.env.STRIPE_IDENTITY_KEY || process.env.PERSONA_API_KEY),
    });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("requests", "Verification requests");
    console.error("GET /api/user/verification error:", err);
    return NextResponse.json({ success: false, error: "Failed to load verification status." }, { status: 500 });
  }
}

/**
 * POST /api/user/verification
 * Submits a Talent or Company verification request for Admin review.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { category, submittedData = {}, documents = [] } = body;

    const allowedTalent = new Set(["professional_profile", "portfolio", "identity_provider", "skill"]);
    const allowedCompany = new Set(["company_business", "identity_provider"]);

    const isAllowed =
      auth.session.accountType === "talent"
        ? allowedTalent.has(category)
        : allowedCompany.has(category);

    if (!isAllowed) {
      return NextResponse.json(
        { success: false, error: `Invalid verification category "${category}" for ${auth.session.accountType} account.` },
        { status: 400 }
      );
    }

    const id = crypto.randomUUID();
    const db = getDb();
    const history = [
      {
        status: "pending",
        actorId: auth.session.userId,
        note: "Submitted by user for administrative verification review",
        timestamp: new Date().toISOString(),
      },
    ];

    try {
      await db.prepare(`
        INSERT INTO verification_requests (
          id, user_id, account_type, category, submitted_data, documents, status, history, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?::jsonb, ?::jsonb, 'pending', ?::jsonb, NOW(), NOW())
      `).run(
        id,
        auth.session.userId,
        auth.session.accountType,
        category,
        JSON.stringify(submittedData || {}),
        JSON.stringify(Array.isArray(documents) ? documents : []),
        JSON.stringify(history)
      );

      if (auth.session.accountType === "company" && category === "company_business") {
        try {
          await db.prepare(`
            UPDATE company_profiles
            SET verification_status = 'pending',
                description = COALESCE(NULLIF(?, ''), description),
                registration_number = COALESCE(NULLIF(?, ''), registration_number),
                updated_at = NOW()
            WHERE user_id = ?
          `).run(
            String(submittedData.description || ""),
            String(submittedData.registrationNumber || ""),
            auth.session.userId
          );
        } catch {
          // Safe ignore if extended columns not migrated yet
        }
      }

      return NextResponse.json(
        {
          success: true,
          requestId: id,
          status: "pending",
          message: "Verification request submitted and queued for administrator review.",
        },
        { status: 201 }
      );
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Verification requests");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/verification error:", error);
    return NextResponse.json({ success: false, error: "Failed to submit verification request." }, { status: 500 });
  }
}
