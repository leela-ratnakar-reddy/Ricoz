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
 * GET /api/user/portfolio
 * Returns portfolio projects for the authenticated talent or requested public talent userId.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const targetUserId = searchParams.get("userId");
    const db = getDb();

    if (targetUserId) {
      try {
        const rows = (await db.prepare(`
          SELECT id, talent_user_id, title, category, description, client_name, year,
                 media_urls, external_url, is_public, view_count, created_at
          FROM talent_portfolio_items
          WHERE talent_user_id = ? AND is_public = TRUE
          ORDER BY created_at DESC
        `).all(targetUserId)) as any[];
        return NextResponse.json({ success: true, portfolio: rows });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationReadResponse("portfolio", "Talent portfolio");
        throw err;
      }
    }

    const auth = await requireUserSession("talent");
    if ("errorResponse" in auth) return auth.errorResponse;

    try {
      const rows = (await db.prepare(`
        SELECT * FROM talent_portfolio_items
        WHERE talent_user_id = ?
        ORDER BY created_at DESC
      `).all(auth.session.userId)) as any[];
      return NextResponse.json({ success: true, portfolio: rows });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationReadResponse("portfolio", "Talent portfolio");
      throw err;
    }
  } catch (error) {
    console.error("GET /api/user/portfolio error:", error);
    return NextResponse.json({ success: false, error: "Failed to load portfolio items." }, { status: 500 });
  }
}

/**
 * POST /api/user/portfolio
 * Creates a new portfolio case study owned by the authenticated talent.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession("talent");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const {
      title,
      category = "Brand Identity",
      description = "",
      clientName = "",
      year = String(new Date().getFullYear()),
      mediaUrls = [],
      externalUrl = "",
      isPublic = true,
    } = body;

    if (!title || typeof title !== "string" || title.trim().length < 2) {
      return NextResponse.json({ success: false, error: "Portfolio title is required." }, { status: 400 });
    }

    const id = crypto.randomUUID();
    const db = getDb();
    try {
      await db.prepare(`
        INSERT INTO talent_portfolio_items (
          id, talent_user_id, title, category, description, client_name, year,
          media_urls, external_url, is_public, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, NOW(), NOW())
      `).run(
        id,
        auth.session.userId,
        title.trim(),
        String(category).trim(),
        String(description).trim(),
        String(clientName).trim(),
        String(year).trim(),
        JSON.stringify(Array.isArray(mediaUrls) ? mediaUrls : []),
        String(externalUrl).trim() || null,
        Boolean(isPublic)
      );

      return NextResponse.json({ success: true, id, message: "Portfolio project added." }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Talent portfolio creation");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/portfolio error:", error);
    return NextResponse.json({ success: false, error: "Failed to save portfolio project." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/portfolio
 * Updates a portfolio item owned by the authenticated talent.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireUserSession("talent");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { id, title, category, description, clientName, year, mediaUrls, externalUrl, isPublic } = body;
    if (!id || typeof id !== "string") {
      return NextResponse.json({ success: false, error: "Portfolio item ID is required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const existing = (await db
        .prepare("SELECT talent_user_id FROM talent_portfolio_items WHERE id = ?")
        .get(id)) as { talent_user_id: string } | null;

      if (!existing) {
        return NextResponse.json({ success: false, error: "Portfolio item not found." }, { status: 404 });
      }
      if (existing.talent_user_id !== auth.session.userId) {
        return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
      }

      const updates: string[] = [];
      const values: unknown[] = [];
      if (title !== undefined) {
        updates.push("title = ?");
        values.push(String(title).trim());
      }
      if (category !== undefined) {
        updates.push("category = ?");
        values.push(String(category).trim());
      }
      if (description !== undefined) {
        updates.push("description = ?");
        values.push(String(description).trim());
      }
      if (clientName !== undefined) {
        updates.push("client_name = ?");
        values.push(String(clientName).trim());
      }
      if (year !== undefined) {
        updates.push("year = ?");
        values.push(String(year).trim());
      }
      if (mediaUrls !== undefined) {
        updates.push("media_urls = ?::jsonb");
        values.push(JSON.stringify(Array.isArray(mediaUrls) ? mediaUrls : []));
      }
      if (externalUrl !== undefined) {
        updates.push("external_url = ?");
        values.push(String(externalUrl).trim() || null);
      }
      if (isPublic !== undefined) {
        updates.push("is_public = ?");
        values.push(Boolean(isPublic));
      }

      if (updates.length > 0) {
        updates.push("updated_at = NOW()");
        values.push(id, auth.session.userId);
        await db
          .prepare(`UPDATE talent_portfolio_items SET ${updates.join(", ")} WHERE id = ? AND talent_user_id = ?`)
          .run(...values);
      }

      return NextResponse.json({ success: true, message: "Portfolio updated." });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Talent portfolio update");
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/user/portfolio error:", error);
    return NextResponse.json({ success: false, error: "Failed to update portfolio." }, { status: 500 });
  }
}

/**
 * DELETE /api/user/portfolio?id=<uuid>
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireUserSession("talent");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Portfolio item ID is required." }, { status: 400 });
    }

    const db = getDb();
    try {
      await db
        .prepare("DELETE FROM talent_portfolio_items WHERE id = ? AND talent_user_id = ?")
        .run(id, auth.session.userId);
      return NextResponse.json({ success: true, message: "Portfolio project deleted." });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Talent portfolio delete");
      throw err;
    }
  } catch (error) {
    console.error("DELETE /api/user/portfolio error:", error);
    return NextResponse.json({ success: false, error: "Failed to delete portfolio." }, { status: 500 });
  }
}
