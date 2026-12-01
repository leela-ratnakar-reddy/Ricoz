import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/conversations/[id]/messages
 * Retrieves messages strictly for authorized conversation participants.
 */
export async function GET(
  _req: NextRequest,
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
      const conv = (await db.prepare(`SELECT * FROM conversations WHERE id = ?`).get(id)) as
        | { participant_a: string; participant_b: string }
        | undefined;

      if (!conv) {
        return NextResponse.json({ success: false, error: "Conversation not found." }, { status: 404 });
      }
      if (conv.participant_a !== session.userId && conv.participant_b !== session.userId) {
        return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
      }

      await db
        .prepare(`UPDATE messages SET is_read = TRUE WHERE conversation_id = ? AND sender_id != ? AND is_read = FALSE`)
        .run(id, session.userId);

      const messages = (await db.prepare(`
        SELECT m.*, u.full_name as sender_name, u.avatar_url as sender_avatar
        FROM messages m
        JOIN user_profiles u ON m.sender_id = u.id
        WHERE m.conversation_id = ?
        ORDER BY m.created_at ASC
      `).all(id)) as any[];

      return NextResponse.json({ success: true, messages });
    } catch (dbErr) {
      if (isMissingSchemaError(dbErr)) {
        return NextResponse.json({ success: true, messages: [], pendingMigration: true });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("GET /api/user/conversations/[id]/messages error:", error);
    return NextResponse.json({ success: false, error: "Failed to retrieve messages." }, { status: 500 });
  }
}

/**
 * POST /api/user/conversations/[id]/messages
 * Appends a message (with optional attachment metadata), enforces blocks & notifies recipient.
 */
export async function POST(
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
    const { content = "", attachments = [] } = body;

    if ((!content || !String(content).trim()) && (!Array.isArray(attachments) || attachments.length === 0)) {
      return NextResponse.json({ success: false, error: "Message text or attachment is required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const conv = (await db.prepare(`SELECT * FROM conversations WHERE id = ?`).get(id)) as
        | { participant_a: string; participant_b: string }
        | undefined;

      if (!conv) {
        return NextResponse.json({ success: false, error: "Conversation not found." }, { status: 404 });
      }
      if (conv.participant_a !== session.userId && conv.participant_b !== session.userId) {
        return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
      }

      const recipientId = conv.participant_a === session.userId ? conv.participant_b : conv.participant_a;

      try {
        const blocked = await db
          .prepare(
            "SELECT id FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1"
          )
          .get(session.userId, recipientId, recipientId, session.userId);
        if (blocked) {
          return NextResponse.json({ success: false, error: "Messaging is blocked between these accounts." }, { status: 403 });
        }
      } catch {
        // user_blocks pending migration
      }

      const msgId = crypto.randomUUID();
      const text = String(content).trim() || (attachments.length > 0 ? `[Attachment: ${attachments[0]?.fileName || "file"}]` : "");

      try {
        await db.prepare(`
          INSERT INTO messages (id, conversation_id, sender_id, content, attachments, is_read, created_at)
          VALUES (?, ?, ?, ?, ?::jsonb, FALSE, NOW())
        `).run(msgId, id, session.userId, text, JSON.stringify(Array.isArray(attachments) ? attachments : []));
      } catch (colErr) {
        if (isMissingSchemaError(colErr)) {
          await db.prepare(`
            INSERT INTO messages (id, conversation_id, sender_id, content, is_read, created_at)
            VALUES (?, ?, ?, ?, FALSE, NOW())
          `).run(msgId, id, session.userId, text);
        } else throw colErr;
      }

      await db
        .prepare("UPDATE conversations SET last_message_text = ?, last_message_at = NOW(), updated_at = NOW() WHERE id = ?")
        .run(text, id);

      await dispatchNotification({
        userId: recipientId,
        title: `Message from ${session.fullName}`,
        message: text.slice(0, 140),
        type: "message",
        link: session.accountType === "company" ? "/dashboard/designer/messages" : "/dashboard/company/messages",
      });

      return NextResponse.json(
        {
          success: true,
          messageId: msgId,
          message: {
            id: msgId,
            conversation_id: id,
            sender_id: session.userId,
            sender_name: session.fullName,
            content: text,
            attachments: Array.isArray(attachments) ? attachments : [],
            is_read: false,
            created_at: new Date().toISOString(),
          },
        },
        { status: 201 }
      );
    } catch (dbErr) {
      if (isMissingSchemaError(dbErr)) {
        return NextResponse.json({ success: true, messageId: crypto.randomUUID(), pendingMigration: true });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("POST /api/user/conversations/[id]/messages error:", error);
    return NextResponse.json({ success: false, error: "Failed to dispatch message." }, { status: 500 });
  }
}
