import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/admin/db";
import { requireUserSession, safeJsonParse } from "@/lib/marketplace/dbHelper";
import { generateSimplePdfBuffer } from "@/lib/marketplace/pdf";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/contracts/[id]/pdf
 * Generates a real downloadable PDF copy of an authorized contract agreement.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await params;
  const db = getDb();

  try {
    const contract = (await db.prepare(`
      SELECT c.*, p.title as project_title, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_contracts c
      JOIN marketplace_projects p ON c.marketplace_project_id = p.id
      JOIN user_profiles cu ON c.company_user_id = cu.id
      JOIN user_profiles tu ON c.talent_user_id = tu.id
      WHERE c.id = ?
    `).get(id)) as any;

    if (!contract) {
      return NextResponse.json({ success: false, error: "Contract not found." }, { status: 404 });
    }
    if (contract.company_user_id !== auth.session.userId && contract.talent_user_id !== auth.session.userId) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
    }

    const deliverables = safeJsonParse<string[]>(contract.deliverables, []);
    const lines = [
      `Contract ID: ${contract.id}`,
      `Version: v${contract.current_version}  |  Status: ${String(contract.status).toUpperCase()}`,
      `Project: ${contract.project_title}`,
      `Client Party: ${contract.company_name}`,
      `Talent Party: ${contract.talent_name}`,
      `Dates: ${contract.start_date || "TBD"} to ${contract.end_date || "TBD"}`,
      "",
      "1. SCOPE OF WORK",
      String(contract.scope_of_work || ""),
      "",
      "2. DELIVERABLES",
      ...(deliverables.length > 0 ? deliverables.map((d, i) => `  ${i + 1}. ${d}`) : ["  As specified in project milestones."]),
      "",
      "3. PAYMENT TERMS",
      String(contract.payment_terms || ""),
      "",
      "4. REVISION CONDITIONS",
      String(contract.revision_conditions || ""),
      "",
      "5. CANCELLATION TERMS",
      String(contract.cancellation_terms || ""),
      "",
      "6. ELECTRONIC ACCEPTANCE LOG (PLATFORM RECORD — NOT A QUALIFIED E-SIGNATURE)",
      `Client Accepted: ${contract.company_accepted_at ? new Date(contract.company_accepted_at).toISOString() : "Pending"}`,
      `Talent Accepted: ${contract.talent_accepted_at ? new Date(contract.talent_accepted_at).toISOString() : "Pending"}`,
    ];

    const pdfBuffer = generateSimplePdfBuffer(contract.title, lines);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="kraftyn-contract-${contract.id.slice(0, 8)}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/user/contracts/[id]/pdf error:", error);
    return NextResponse.json({ success: false, error: "Failed to generate contract PDF." }, { status: 500 });
  }
}
