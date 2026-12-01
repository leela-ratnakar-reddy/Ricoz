import { NextRequest, NextResponse } from "next/server";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError, safeJsonParse } from "@/lib/marketplace/dbHelper";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/notifications
 * Retrieves stored notifications + optional notification preferences for authenticated user.
 */
export async function GET() {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const db = getDb();
    const rows = (await db.prepare(`
      SELECT id, title, message, type, link, is_read, created_at
      FROM notifications
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 50
    `).all(session.userId)) as any[];

    let preferences = {
      emailEnabled: true,
      inAppEnabled: true,
      categories: {} as Record<string, boolean>,
    };

    try {
      const prefRow = (await db
        .prepare("SELECT email_enabled, in_app_enabled, preferences FROM notification_preferences WHERE user_id = ?")
        .get(session.userId)) as any;
      if (prefRow) {
        preferences = {
          emailEnabled: prefRow.email_enabled !== false,
          inAppEnabled: prefRow.in_app_enabled !== false,
          categories: safeJsonParse<Record<string, boolean>>(prefRow.preferences, {}),
        };
      }
    } catch {
      // notification_preferences pending migration
    }

    const unreadCount = rows.filter((r) => !r.is_read).length;

    return NextResponse.json({
      success: true,
      notifications: rows,
      unreadCount,
      preferences,
    });
  } catch (error) {
    console.error("GET /api/user/notifications error:", error);
    return NextResponse.json({ success: false, error: "Failed to retrieve notifications." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/notifications
 * Updates notification read state OR notification preferences.
 */
export async function PATCH(req: NextRequest) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const body = await req.json();
    const { notificationId, markAllRead, updatePreferences } = body;
    const db = getDb();

    if (updatePreferences) {
      try {
        await db.prepare(`
          INSERT INTO notification_preferences (user_id, email_enabled, in_app_enabled, preferences, updated_at)
          VALUES (?, ?, ?, ?::jsonb, NOW())
          ON CONFLICT (user_id) DO UPDATE SET
            email_enabled = EXCLUDED.email_enabled,
            in_app_enabled = EXCLUDED.in_app_enabled,
            preferences = EXCLUDED.preferences,
            updated_at = NOW()
        `).run(
          session.userId,
          Boolean(updatePreferences.emailEnabled ?? true),
          Boolean(updatePreferences.inAppEnabled ?? true),
          JSON.stringify(updatePreferences.categories || {})
        );
        return NextResponse.json({ success: true, message: "Notification preferences saved." });
      } catch (err) {
        if (isMissingSchemaError(err)) {
          return NextResponse.json({ success: false, pendingMigration: true, error: "Preferences pending migration." }, { status: 503 });
        }
        throw err;
      }
    }

    if (markAllRead) {
      await db.prepare(`UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE`).run(session.userId);
      return NextResponse.json({ success: true, message: "All notifications marked as read." });
    }

    if (!notificationId || typeof notificationId !== "string") {
      return NextResponse.json({ success: false, error: "Notification ID is required." }, { status: 400 });
    }

    await db.prepare(`UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?`).run(notificationId, session.userId);
    return NextResponse.json({ success: true, message: "Notification marked as read." });
  } catch (error) {
    console.error("PATCH /api/user/notifications error:", error);
    return NextResponse.json({ success: false, error: "Failed to update notification." }, { status: 500 });
  }
}
