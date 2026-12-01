import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
  safeJsonParse,
} from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/assessments
 * Lists active skill assessments WITHOUT exposing correct answers, plus user's attempt history.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const [assessments, attempts] = await Promise.all([
      db.prepare("SELECT * FROM skill_assessments WHERE is_active = TRUE ORDER BY created_at DESC").all(),
      db.prepare(`
        SELECT a.*, s.title as assessment_title, s.skill_name
        FROM assessment_attempts a
        JOIN skill_assessments s ON a.assessment_id = s.id
        WHERE a.talent_user_id = ?
        ORDER BY a.started_at DESC
      `).all(auth.session.userId),
    ]);

    // Strip correctAnswer keys before sending questions to client!
    const sanitizedAssessments = (assessments as any[]).map((ass) => {
      const qs = safeJsonParse<any[]>(ass.questions, []);
      return {
        ...ass,
        questions: qs.map((q) => ({
          id: q.id,
          prompt: q.prompt,
          options: q.options || [],
          type: q.type || "multiple_choice",
        })),
      };
    });

    return NextResponse.json({
      success: true,
      assessments: sanitizedAssessments,
      attempts,
      methodologyNotice:
        "Assessed skills represent objective quiz completion recorded on-platform and are kept separate from admin-verified credentials or self-reported skills.",
    });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("assessments", "Skill assessments");
    console.error("GET /api/user/assessments error:", err);
    return NextResponse.json({ success: false, error: "Failed to load assessments." }, { status: 500 });
  }
}

/**
 * POST /api/user/assessments
 * Submits a talent assessment attempt and computes score server-side without revealing answer keys prior to submission.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession("talent");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { assessmentId, answers = {} } = await req.json();
    if (!assessmentId) {
      return NextResponse.json({ success: false, error: "assessmentId is required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const assessment = (await db
        .prepare("SELECT * FROM skill_assessments WHERE id = ? AND is_active = TRUE")
        .get(assessmentId)) as any;

      if (!assessment) {
        return NextResponse.json({ success: false, error: "Assessment not found or inactive." }, { status: 404 });
      }

      const questions = safeJsonParse<any[]>(assessment.questions, []);
      if (questions.length === 0) {
        return NextResponse.json({ success: false, error: "Assessment contains no active questions." }, { status: 400 });
      }

      let correctCount = 0;
      for (const q of questions) {
        if (q.correctAnswer !== undefined && String(answers[q.id] || "") === String(q.correctAnswer)) {
          correctCount++;
        }
      }

      const score = Math.round((correctCount / questions.length) * 100);
      const passed = score >= Number(assessment.passing_score || 70);
      const attemptId = crypto.randomUUID();

      await db.prepare(`
        INSERT INTO assessment_attempts (
          id, assessment_id, talent_user_id, answers, score, passed, status, started_at, submitted_at
        ) VALUES (?, ?, ?, ?::jsonb, ?, ?, 'graded', NOW(), NOW())
      `).run(attemptId, assessmentId, auth.session.userId, JSON.stringify(answers), score, passed);

      return NextResponse.json(
        {
          success: true,
          attemptId,
          score,
          passed,
          passingScore: Number(assessment.passing_score || 70),
          note: "Assessed score recorded. Self-reported skills and verified badges remain distinct.",
        },
        { status: 201 }
      );
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Skill assessments");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/assessments error:", error);
    return NextResponse.json({ success: false, error: "Failed to grade assessment." }, { status: 500 });
  }
}
