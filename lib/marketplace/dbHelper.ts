import { NextResponse } from "next/server";
import { getCurrentUserSession, UserSessionPayload } from "@/lib/auth/userAuth";
import { getDb } from "@/lib/admin/db";

export function isMissingSchemaError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "");
  return (
    msg.includes("does not exist") ||
    msg.includes("42P01") ||
    msg.includes("42703") ||
    msg.includes("DATABASE_VALIDATION_ERROR")
  );
}

export function pendingMigrationReadResponse(dataKey: string, feature: string) {
  return NextResponse.json({
    success: true,
    [dataKey]: [],
    pendingMigration: true,
    note: `${feature} requires executing migration 004_kraftyn_v5_marketplace.sql in InsForge PostgreSQL.`,
  });
}

export function pendingMigrationWriteResponse(feature: string) {
  return NextResponse.json(
    {
      success: false,
      pendingMigration: true,
      error: `${feature} requires executing migration 004_kraftyn_v5_marketplace.sql in InsForge PostgreSQL.`,
    },
    { status: 503 }
  );
}

export async function requireUserSession(
  requiredRole?: "talent" | "company"
): Promise<{ session: UserSessionPayload } | { errorResponse: NextResponse }> {
  const session = await getCurrentUserSession();
  if (!session) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  if (requiredRole && session.accountType !== requiredRole) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: `Only ${requiredRole} accounts are permitted to perform this action.`,
        },
        { status: 403 }
      ),
    };
  }
  return { session };
}

export function parsePagination(searchParams: URLSearchParams, defaultLimit = 12, maxLimit = 50) {
  const pageRaw = Number(searchParams.get("page") || "1");
  const limitRaw = Number(searchParams.get("limit") || String(defaultLimit));
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(Math.floor(limitRaw), maxLimit) : defaultLimit;
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

export function safeJsonParse<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "object") return val as T;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export async function writeUserAuditLog(params: {
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}) {
  try {
    const db = getDb();
    await db.query(
      `INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, change_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        params.actorId,
        params.actorName,
        params.actorRole,
        params.action,
        params.entityType,
        params.entityId,
        params.summary.slice(0, 500),
      ]
    );
  } catch {
    // Audit logging must not block primary workflows
  }
}
