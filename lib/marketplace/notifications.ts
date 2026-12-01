import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import { getInsforgeAdminClient } from "@/lib/insforge";
import { safeJsonParse } from "./dbHelper";

export type NotificationCategory =
  | "opportunity"
  | "application"
  | "proposal"
  | "shortlist"
  | "message"
  | "project"
  | "milestone"
  | "deliverable"
  | "invoice"
  | "payment"
  | "verification"
  | "review"
  | "dispute"
  | "warning";

export interface DispatchNotificationInput {
  userId: string;
  title: string;
  message: string;
  type: NotificationCategory | string;
  link?: string | null;
  sendEmail?: boolean;
}

/**
 * Centralized Marketplace Notification Dispatcher.
 * - Respects user notification_preferences when migrated.
 * - Deduplicates identical notifications created within the last 5 minutes.
 * - Optionally sends email via InsForge when user email preferences permit.
 */
export async function dispatchNotification(input: DispatchNotificationInput): Promise<void> {
  if (!input.userId || !input.title || !input.message) return;
  const db = getDb();

  let inAppEnabled = true;
  let emailEnabled = true;
  let userEmail: string | null = null;

  try {
    const prefRow = (await db
      .prepare("SELECT in_app_enabled, email_enabled, preferences FROM notification_preferences WHERE user_id = ?")
      .get(input.userId)) as { in_app_enabled?: boolean; email_enabled?: boolean; preferences?: unknown } | null;

    if (prefRow) {
      inAppEnabled = prefRow.in_app_enabled !== false;
      emailEnabled = prefRow.email_enabled !== false;
      const catPrefs = safeJsonParse<Record<string, boolean>>(prefRow.preferences, {});
      if (catPrefs[input.type] === false) {
        inAppEnabled = false;
        emailEnabled = false;
      }
    }
  } catch {
    // Table notification_preferences may not be migrated yet; proceed with defaults
  }

  if (inAppEnabled) {
    try {
      // Prevent duplicate notification for same event within 5 minutes
      const existing = await db
        .prepare(
          `SELECT id FROM notifications
           WHERE user_id = ? AND title = ? AND message = ? AND created_at > NOW() - INTERVAL '5 minutes'
           LIMIT 1`
        )
        .get(input.userId, input.title, input.message);

      if (!existing) {
        await db
          .prepare(
            `INSERT INTO notifications (id, user_id, title, message, type, link, is_read, created_at)
             VALUES (?, ?, ?, ?, ?, ?, FALSE, NOW())`
          )
          .run(
            crypto.randomUUID(),
            input.userId,
            input.title.slice(0, 180),
            input.message.slice(0, 600),
            input.type,
            input.link || null
          );
      }
    } catch (err) {
      console.warn("Notification DB insert warning:", err);
    }
  }

  if (input.sendEmail && emailEnabled) {
    try {
      const userRow = (await db
        .prepare("SELECT email FROM user_profiles WHERE id = ?")
        .get(input.userId)) as { email?: string } | null;
      userEmail = userRow?.email || null;
      if (userEmail) {
        const adminClient = getInsforgeAdminClient();
        await adminClient.emails.send({
          to: userEmail,
          subject: `[KRAFTYN] ${input.title}`,
          html: `<div style="font-family:sans-serif;max-width:560px;margin:auto;padding:24px;background:#FBF6F0;color:#38241F;border:1px solid #E6D8CF;border-radius:12px;">
            <h2 style="margin:0 0 12px 0;color:#541719;">${escapeHtml(input.title)}</h2>
            <p style="line-height:1.6;">${escapeHtml(input.message)}</p>
            ${input.link ? `<p style="margin-top:20px;"><a href="${escapeHtml(input.link)}" style="background:#541719;color:#FFF9F3;padding:10px 18px;border-radius:999px;text-decoration:none;font-size:13px;">View in KRAFTYN</a></p>` : ""}
          </div>`,
        });
      }
    } catch {
      // Email delivery is best-effort when email infrastructure is configured
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
