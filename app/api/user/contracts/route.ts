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
import { getClientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/contracts
 * Lists contracts where the authenticated user is either company or talent.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = getDb();
  try {
    const contracts = (await db.prepare(`
      SELECT c.*, p.title as project_title, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_contracts c
      JOIN marketplace_projects p ON c.marketplace_project_id = p.id
      JOIN user_profiles cu ON c.company_user_id = cu.id
      JOIN user_profiles tu ON c.talent_user_id = tu.id
      WHERE c.company_user_id = ? OR c.talent_user_id = ?
      ORDER BY c.updated_at DESC
    `).all(auth.session.userId, auth.session.userId)) as any[];

    return NextResponse.json({ success: true, contracts });
  } catch (err) {
    if (isMissingSchemaError(err)) return pendingMigrationReadResponse("contracts", "Marketplace contracts");
    console.error("GET /api/user/contracts error:", err);
    return NextResponse.json({ success: false, error: "Failed to load contracts." }, { status: 500 });
  }
}

/**
 * POST /api/user/contracts
 * Generates a new contract agreement draft for a marketplace project (company only)
 * and stores initial immutable snapshot in contract_versions.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession("company");
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const {
      marketplaceProjectId,
      title,
      scopeOfWork,
      deliverables = [],
      milestones = [],
      paymentTerms = "Milestone-based invoicing upon explicit deliverable approval.",
      startDate = null,
      endDate = null,
      revisionConditions = "Up to 2 structured revision rounds per milestone deliverable.",
      cancellationTerms = "Either party may terminate with 7 days written notice; completed approved milestones remain payable.",
    } = body;

    if (!marketplaceProjectId || !title || !scopeOfWork) {
      return NextResponse.json(
        { success: false, error: "marketplaceProjectId, title, and scopeOfWork are required." },
        { status: 400 }
      );
    }

    const db = getDb();
    try {
      const project = (await db
        .prepare("SELECT * FROM marketplace_projects WHERE id = ?")
        .get(marketplaceProjectId)) as any;

      if (!project || project.company_user_id !== auth.session.userId) {
        return NextResponse.json({ success: false, error: "Project not found or unauthorized." }, { status: 403 });
      }

      const contractId = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO marketplace_contracts (
          id, marketplace_project_id, proposal_id, company_user_id, talent_user_id,
          title, scope_of_work, deliverables, milestones, payment_terms,
          start_date, end_date, revision_conditions, cancellation_terms,
          status, current_version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?, 'pending_acceptance', 1, NOW(), NOW())
      `).run(
        contractId,
        marketplaceProjectId,
        project.proposal_id || null,
        project.company_user_id,
        project.talent_user_id,
        String(title).trim(),
        String(scopeOfWork).trim(),
        JSON.stringify(Array.isArray(deliverables) ? deliverables : []),
        JSON.stringify(Array.isArray(milestones) ? milestones : []),
        String(paymentTerms).trim(),
        startDate || null,
        endDate || null,
        String(revisionConditions).trim(),
        String(cancellationTerms).trim()
      );

      await db.prepare(`
        INSERT INTO contract_versions (id, contract_id, version_number, snapshot, change_summary, created_by, created_at)
        VALUES (?, ?, 1, ?::jsonb, 'Initial agreement issued', ?, NOW())
      `).run(
        crypto.randomUUID(),
        contractId,
        JSON.stringify({ title, scopeOfWork, paymentTerms, deliverables, milestones, revisionConditions, cancellationTerms }),
        auth.session.userId
      );

      await dispatchNotification({
        userId: project.talent_user_id,
        title: "New Contract Agreement Pending Review",
        message: `${auth.session.fullName} issued agreement "${String(title).trim()}" for your review and acceptance.`,
        type: "project",
        link: "/dashboard/designer/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, contractId, message: "Contract created and dispatched for review." }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Marketplace contracts");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/contracts error:", error);
    return NextResponse.json({ success: false, error: "Failed to create contract." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/contracts
 * Handles explicit bilateral contract acceptance (with IP + timestamp audit),
 * amendment versioning (resets acceptance when terms change!), and change requests.
 * Note: Explicitly records bilateral electronic acceptance, NOT qualified digital signatures.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { contractId, action, scopeOfWork, paymentTerms, changeSummary = "" } = body;
    if (!contractId || !action) {
      return NextResponse.json({ success: false, error: "contractId and action are required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const contract = (await db.prepare("SELECT * FROM marketplace_contracts WHERE id = ?").get(contractId)) as any;
      if (!contract) {
        return NextResponse.json({ success: false, error: "Contract not found." }, { status: 404 });
      }

      const isCompany = contract.company_user_id === auth.session.userId;
      const isTalent = contract.talent_user_id === auth.session.userId;
      if (!isCompany && !isTalent) {
        return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
      }

      const peerId = isCompany ? contract.talent_user_id : contract.company_user_id;
      const clientIp = getClientIp(req);

      if (action === "accept") {
        if (contract.status === "terminated") {
          return NextResponse.json({ success: false, error: "Terminated contracts cannot be accepted." }, { status: 400 });
        }

        if (isCompany) {
          await db.prepare("UPDATE marketplace_contracts SET company_accepted_at = NOW(), company_acceptance_ip = ?, updated_at = NOW() WHERE id = ?").run(clientIp, contractId);
        } else {
          await db.prepare("UPDATE marketplace_contracts SET talent_accepted_at = NOW(), talent_acceptance_ip = ?, updated_at = NOW() WHERE id = ?").run(clientIp, contractId);
        }

        const updated = (await db.prepare("SELECT company_accepted_at, talent_accepted_at FROM marketplace_contracts WHERE id = ?").get(contractId)) as any;
        const bothAccepted = Boolean(updated?.company_accepted_at && updated?.talent_accepted_at);
        const nextStatus = bothAccepted ? "active" : "pending_acceptance";

        await db.prepare("UPDATE marketplace_contracts SET status = ?, updated_at = NOW() WHERE id = ?").run(nextStatus, contractId);

        await dispatchNotification({
          userId: peerId,
          title: bothAccepted ? "Contract Active (Both Parties Accepted)" : "Contract Accepted by Counterparty",
          message: bothAccepted
            ? `Agreement "${contract.title}" is now active with bilateral acceptance recorded.`
            : `${auth.session.fullName} accepted agreement "${contract.title}". Awaiting your acceptance.`,
          type: "project",
          link: isCompany ? "/dashboard/designer/workspace" : "/dashboard/company/workspace",
        });

        return NextResponse.json({ success: true, status: nextStatus, bothAccepted });
      }

      if (action === "request_changes") {
        await db.prepare("UPDATE marketplace_contracts SET status = 'changes_requested', updated_at = NOW() WHERE id = ?").run(contractId);
        await dispatchNotification({
          userId: peerId,
          title: "Contract Revisions Requested",
          message: `${auth.session.fullName} requested modifications to "${contract.title}": ${changeSummary}`,
          type: "project",
          link: isCompany ? "/dashboard/designer/workspace" : "/dashboard/company/workspace",
        });
        return NextResponse.json({ success: true, status: "changes_requested" });
      }

      if (action === "amend") {
        if (!isCompany) {
          return NextResponse.json({ success: false, error: "Only the issuing company can publish formal amendments." }, { status: 403 });
        }
        const nextVersion = Number(contract.current_version || 1) + 1;
        await db.prepare(`
          UPDATE marketplace_contracts
          SET scope_of_work = COALESCE(?, scope_of_work),
              payment_terms = COALESCE(?, payment_terms),
              status = 'pending_acceptance',
              company_accepted_at = NULL,
              talent_accepted_at = NULL,
              current_version = ?,
              updated_at = NOW()
          WHERE id = ?
        `).run(scopeOfWork || null, paymentTerms || null, nextVersion, contractId);

        await db.prepare(`
          INSERT INTO contract_versions (id, contract_id, version_number, snapshot, change_summary, created_by, created_at)
          VALUES (?, ?, ?, ?::jsonb, ?, ?, NOW())
        `).run(
          crypto.randomUUID(),
          contractId,
          nextVersion,
          JSON.stringify({ scopeOfWork: scopeOfWork || contract.scope_of_work, paymentTerms: paymentTerms || contract.payment_terms }),
          String(changeSummary || "Agreement amended"),
          auth.session.userId
        );

        return NextResponse.json({ success: true, version: nextVersion, status: "pending_acceptance" });
      }

      if (action === "complete" || action === "terminate") {
        const finalStatus = action === "complete" ? "completed" : "terminated";
        await db.prepare("UPDATE marketplace_contracts SET status = ?, updated_at = NOW() WHERE id = ?").run(finalStatus, contractId);
        return NextResponse.json({ success: true, status: finalStatus });
      }

      return NextResponse.json({ success: false, error: "Invalid contract action." }, { status: 400 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Marketplace contracts");
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/user/contracts error:", error);
    return NextResponse.json({ success: false, error: "Failed to update contract." }, { status: 500 });
  }
}
