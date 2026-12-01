import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getCurrentUserSession } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";
import { isMissingSchemaError } from "@/lib/marketplace/dbHelper";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/conversations
 * Retrieves conversation threads for authenticated user, excluding blocked users,
 * with optional search query and archived toggle.
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const includeArchived = searchParams.get("archived") === "true";

    const db = getDb();
    try {
      const rows = (await db.prepare(`
        SELECT c.*,
               CASE WHEN c.participant_a = ? THEN c.participant_b ELSE c.participant_a END as peer_id,
               u.full_name as peer_name,
               u.avatar_url as peer_avatar,
               u.account_type as peer_role,
               (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.is_read = FALSE) as unread_count
        FROM conversations c
        JOIN user_profiles u ON (CASE WHEN c.participant_a = ? THEN c.participant_b ELSE c.participant_a END) = u.id
        WHERE (c.participant_a = ? OR c.participant_b = ?)
        ORDER BY c.last_message_at DESC
      `).all(session.userId, session.userId, session.userId, session.userId, session.userId)) as any[];

      // Filter blocked peers gracefully if user_blocks exists
      let blockedSet = new Set<string>();
      try {
        const blocks = (await db
          .prepare("SELECT blocked_id FROM user_blocks WHERE blocker_id = ?")
          .all(session.userId)) as Array<{ blocked_id: string }>;
        blockedSet = new Set(blocks.map((b) => b.blocked_id));
      } catch {
        // user_blocks pending migration
      }

      const filtered = rows.filter((c) => {
        if (blockedSet.has(c.peer_id)) return false;
        const isArchivedForMe =
          c.participant_a === session.userId ? Boolean(c.is_archived_a) : Boolean(c.is_archived_b);
        if (!includeArchived && isArchivedForMe) return false;
        if (q) {
          const text = `${c.peer_name || ""} ${c.last_message_text || ""}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });

      const totalUnread = filtered.reduce((acc, c) => acc + Number(c.unread_count || 0), 0);

      return NextResponse.json({
        success: true,
        conversations: filtered,
        totalUnread,
      });
    } catch (dbErr: any) {
      if (isMissingSchemaError(dbErr)) {
        return NextResponse.json({ success: true, conversations: [], totalUnread: 0, pendingMigration: true });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("GET /api/user/conversations error:", error);
    return NextResponse.json({ success: false, error: "Failed to retrieve conversations." }, { status: 500 });
  }
}

/**
 * POST /api/user/conversations
 * Finds or initiates a conversation thread (respecting block list).
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getCurrentUserSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const body = await req.json();
    const { recipientId, projectId = null, opportunityId = null, initialMessage = "" } = body;

    if (!recipientId || typeof recipientId !== "string") {
      return NextResponse.json({ success: false, error: "recipientId is required." }, { status: 400 });
    }
    if (recipientId === session.userId) {
      return NextResponse.json({ success: false, error: "Cannot start a conversation with yourself." }, { status: 400 });
    }

    const db = getDb();

    // Enforce block rules
    try {
      const blocked = await db
        .prepare(
          "SELECT id FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1"
        )
        .get(session.userId, recipientId, recipientId, session.userId);
      if (blocked) {
        return NextResponse.json(
          { success: false, error: "Messaging unavailable: one party has blocked communication." },
          { status: 403 }
        );
      }
    } catch {
      // user_blocks pending migration
    }

    try {
      const existing = (await db.prepare(`
        SELECT id FROM conversations
        WHERE (participant_a = ? AND participant_b = ?)
           OR (participant_a = ? AND participant_b = ?)
        LIMIT 1
      `).get(session.userId, recipientId, recipientId, session.userId)) as { id: string } | undefined;

      let convId = existing?.id;

      if (!convId) {
        convId = crypto.randomUUID();
        try {
          await db.prepare(`
            INSERT INTO conversations (
              id, participant_a, participant_b, project_id, opportunity_id,
              last_message_text, last_message_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW(), NOW())
          `).run(convId, session.userId, recipientId, projectId || null, opportunityId || null, initialMessage.trim());
        } catch (colErr) {
          if (isMissingSchemaError(colErr)) {
            await db.prepare(`
              INSERT INTO conversations (
                id, participant_a, participant_b, project_id,
                last_message_text, last_message_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), NOW())
            `).run(convId, session.userId, recipientId, projectId || null, initialMessage.trim());
          } else throw colErr;
        }
      }

      if (initialMessage && initialMessage.trim()) {
        await db.prepare(`
          INSERT INTO messages (id, conversation_id, sender_id, content, is_read, created_at)
          VALUES (?, ?, ?, ?, FALSE, NOW())
        `).run(crypto.randomUUID(), convId, session.userId, initialMessage.trim());

        await db
          .prepare("UPDATE conversations SET last_message_text = ?, last_message_at = NOW(), updated_at = NOW() WHERE id = ?")
          .run(initialMessage.trim(), convId);

        await dispatchNotification({
          userId: recipientId,
          title: `New Message from ${session.fullName}`,
          message: initialMessage.trim().slice(0, 140),
          type: "message",
          link: session.accountType === "company" ? "/dashboard/designer/messages" : "/dashboard/company/messages",
        });
      }

      return NextResponse.json({ success: true, conversationId: convId, message: "Conversation initiated." }, { status: 201 });
    } catch (dbErr: any) {
      if (isMissingSchemaError(dbErr)) {
        return NextResponse.json({ success: true, conversationId: crypto.randomUUID(), pendingMigration: true });
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("POST /api/user/conversations error:", error);
    return NextResponse.json({ success: false, error: "Failed to initiate conversation." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/conversations
 * Archive or unarchive a conversation thread for the authenticated user.
 */
export async function PATCH(req: NextRequest) {
  const session = await getCurrentUserSession();
  if (!session) {
    return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
  }

  try {
    const { conversationId, archived = true } = await req.json();
    if (!conversationId) {
      return NextResponse.json({ success: false, error: "conversationId is required." }, { status: 400 });
    }
    const db = getDb();
    const conv = (await db
      .prepare("SELECT participant_a, participant_b FROM conversations WHERE id = ?")
      .get(conversationId)) as { participant_a: string; participant_b: string } | undefined;

    if (!conv || (conv.participant_a !== session.userId && conv.participant_b !== session.userId)) {
      return NextResponse.json({ success: false, error: "Conversation not found or unauthorized." }, { status: 403 });
    }

    const col = conv.participant_a === session.userId ? "is_archived_a" : "is_archived_b";
    try {
      await db.prepare(`UPDATE conversations SET ${col} = ?, updated_at = NOW() WHERE id = ?`).run(Boolean(archived), conversationId);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        return NextResponse.json({ success: false, pendingMigration: true, error: "Archiving pending migration." }, { status: 503 });
      }
      throw err;
    }
    return NextResponse.json({ success: true, archived: Boolean(archived) });
  } catch (error) {
    console.error("PATCH /api/user/conversations error:", error);
    return NextResponse.json({ success: false, error: "Failed to update conversation." }, { status: 500 });
  }
}
