import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
} from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/reviews?userId=<uuid>
 * Returns published reviews received by userId (or current user's given/received reviews).
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const revieweeId = searchParams.get("userId");
  const db = getDb();

  try {
    if (revieweeId) {
      const reviews = (await db.prepare(`
        SELECT r.*, u.full_name as reviewer_name, p.title as project_title
        FROM marketplace_reviews r
        JOIN user_profiles u ON r.reviewer_id = u.id
        JOIN marketplace_projects p ON r.marketplace_project_id = p.id
        WHERE r.reviewee_id = ? AND r.moderation_status = 'published'
        ORDER BY r.created_at DESC
      `).all(revieweeId)) as any[];

      const count = reviews.length;
      const averageRating =
        count > 0
          ? Number((reviews.reduce((sum, r) => sum + Number(r.overall_rating || 0), 0) / count).toFixed(2))
          : null;

      return NextResponse.json({ success: true, reviews, averageRating, reviewCount: count });
    }

    const auth = await requireUserSession();
    if ("errorResponse" in auth) return auth.errorResponse;

    const myReviews = (await db.prepare(`
      SELECT r.*, u.full_name as reviewee_name, ru.full_name as reviewer_name, p.title as project_title
      FROM marketplace_reviews r
      JOIN user_profiles u ON r.reviewee_id = u.id
      JOIN user_profiles ru ON r.reviewer_id = ru.id
      JOIN marketplace_projects p ON r.marketplace_project_id = p.id
      WHERE r.reviewer_id = ? OR r.reviewee_id = ?
      ORDER BY r.created_at DESC
    `).all(auth.session.userId, auth.session.userId)) as any[];

    return NextResponse.json({ success: true, reviews: myReviews });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("reviews", "Marketplace reviews");
    console.error("GET /api/user/reviews error:", err);
    return NextResponse.json({ success: false, error: "Failed to load reviews." }, { status: 500 });
  }
}

/**
 * POST /api/user/reviews
 * Two-sided rating & review submission strictly for COMPLETED marketplace projects.
 * Prevents duplicate reviews, self-reviews, and reviews on incomplete projects.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { marketplaceProjectId, overallRating, criteriaRatings = {}, writtenFeedback } = body;

    if (!marketplaceProjectId) {
      return NextResponse.json({ success: false, error: "marketplaceProjectId is required." }, { status: 400 });
    }
    const ratingNum = Number(overallRating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return NextResponse.json({ success: false, error: "Overall rating must be an integer between 1 and 5." }, { status: 400 });
    }
    if (!writtenFeedback || String(writtenFeedback).trim().length < 10) {
      return NextResponse.json({ success: false, error: "Written review must be at least 10 characters." }, { status: 400 });
    }

    const db = getDb();
    try {
      const project = (await db
        .prepare("SELECT * FROM marketplace_projects WHERE id = ?")
        .get(marketplaceProjectId)) as any;

      if (!project) {
        return NextResponse.json({ success: false, error: "Project not found." }, { status: 404 });
      }
      if (project.company_user_id !== auth.session.userId && project.talent_user_id !== auth.session.userId) {
        return NextResponse.json({ success: false, error: "Unauthorized: Only project participants can submit reviews." }, { status: 403 });
      }
      if (project.status !== "completed") {
        return NextResponse.json(
          { success: false, error: "Reviews may only be submitted after the project status is genuinely Completed." },
          { status: 400 }
        );
      }

      const revieweeId =
        project.company_user_id === auth.session.userId ? project.talent_user_id : project.company_user_id;

      if (revieweeId === auth.session.userId) {
        return NextResponse.json({ success: false, error: "Self-reviews are not permitted." }, { status: 400 });
      }

      const existing = await db
        .prepare("SELECT id FROM marketplace_reviews WHERE marketplace_project_id = ? AND reviewer_id = ?")
        .get(marketplaceProjectId, auth.session.userId);
      if (existing) {
        return NextResponse.json({ success: false, error: "You have already submitted a review for this project." }, { status: 409 });
      }

      const reviewId = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO marketplace_reviews (
          id, marketplace_project_id, reviewer_id, reviewee_id, reviewer_role,
          overall_rating, criteria_ratings, written_feedback, moderation_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, 'published', NOW(), NOW())
      `).run(
        reviewId,
        marketplaceProjectId,
        auth.session.userId,
        revieweeId,
        auth.session.accountType,
        ratingNum,
        JSON.stringify(criteriaRatings || {}),
        String(writtenFeedback).trim()
      );

      await dispatchNotification({
        userId: revieweeId,
        title: "New Project Review Received",
        message: `${auth.session.fullName} left a ${ratingNum}/5 review for "${project.title}".`,
        type: "review",
        link: project.company_user_id === revieweeId ? "/dashboard/company/workspace" : "/dashboard/designer/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, reviewId, message: "Review published." }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Marketplace reviews");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/reviews error:", error);
    return NextResponse.json({ success: false, error: "Failed to publish review." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/reviews
 * Allows reviewee to add an official response OR any authenticated user to report an inappropriate review.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { reviewId, action, responseText } = bodyParseFallback(await req.json());
    if (!reviewId) {
      return NextResponse.json({ success: false, error: "reviewId is required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const review = (await db.prepare("SELECT * FROM marketplace_reviews WHERE id = ?").get(reviewId)) as any;
      if (!review) {
        return NextResponse.json({ success: false, error: "Review not found." }, { status: 404 });
      }

      if (action === "respond") {
        if (review.reviewee_id !== auth.session.userId) {
          return NextResponse.json({ success: false, error: "Only the reviewed party can post a reply." }, { status: 403 });
        }
        if (!responseText || String(responseText).trim().length < 2) {
          return NextResponse.json({ success: false, error: "Response text is required." }, { status: 400 });
        }
        await db
          .prepare("UPDATE marketplace_reviews SET company_response = ?, updated_at = NOW() WHERE id = ?")
          .run(String(responseText).trim(), reviewId);
        return NextResponse.json({ success: true, message: "Response posted." });
      }

      if (action === "report") {
        await db.prepare("UPDATE marketplace_reviews SET is_reported = TRUE, updated_at = NOW() WHERE id = ?").run(reviewId);
        return NextResponse.json({ success: true, message: "Review flagged for moderator inspection." });
      }

      return NextResponse.json({ success: false, error: "Invalid action." }, { status: 400 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Marketplace reviews");
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/user/reviews error:", error);
    return NextResponse.json({ success: false, error: "Failed to update review." }, { status: 500 });
  }
}

function bodyParseFallback(b: any) {
  return b || {};
}
