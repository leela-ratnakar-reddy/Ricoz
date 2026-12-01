import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/admin/db";
import { requireUserSession, safeJsonParse } from "@/lib/marketplace/dbHelper";
import { generateSimplePdfBuffer } from "@/lib/marketplace/pdf";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/invoices/[id]/pdf
 * Downloads an authorized PDF invoice statement.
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
    const inv = (await db.prepare(`
      SELECT i.*, p.title as project_title, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_invoices i
      JOIN marketplace_projects p ON i.marketplace_project_id = p.id
      JOIN user_profiles cu ON i.company_user_id = cu.id
      JOIN user_profiles tu ON i.talent_user_id = tu.id
      WHERE i.id = ?
    `).get(id)) as any;

    if (!inv) {
      return NextResponse.json({ success: false, error: "Invoice not found." }, { status: 404 });
    }
    if (inv.company_user_id !== auth.session.userId && inv.talent_user_id !== auth.session.userId) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 403 });
    }

    const lineItems = safeJsonParse<any[]>(inv.line_items, []);
    const lines = [
      `Invoice Number: ${inv.invoice_number}`,
      `Status: ${String(inv.status).toUpperCase()}`,
      `Project: ${inv.project_title}`,
      `Bill To (Client): ${inv.company_name}`,
      `Payable Specialist: ${inv.talent_name}`,
      `Due Date: ${inv.due_date || "Upon Receipt"}`,
      `Issued: ${new Date(inv.created_at).toISOString().split("T")[0]}`,
      "",
      "LINE ITEMS:",
      ...lineItems.map(
        (it, i) =>
          `  ${i + 1}. ${it.description}  —  Qty ${it.quantity} x ${inv.currency} ${Number(it.unitPrice).toFixed(2)} = ${inv.currency} ${(Number(it.quantity) * Number(it.unitPrice)).toFixed(2)}`
      ),
      "",
      `Subtotal: ${inv.currency} ${Number(inv.subtotal).toFixed(2)}`,
      `Tax (${Number(inv.tax_rate).toFixed(2)}%): ${inv.currency} ${Number(inv.tax_amount).toFixed(2)}`,
      `TOTAL DUE: ${inv.currency} ${Number(inv.total_amount).toFixed(2)}`,
      "",
      `Paid Timestamp: ${inv.paid_at ? new Date(inv.paid_at).toISOString() : "Unpaid / Awaiting verified provider settlement"}`,
    ];

    const pdfBuffer = generateSimplePdfBuffer(`INVOICE ${inv.invoice_number}`, lines);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${inv.invoice_number}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/user/invoices/[id]/pdf error:", error);
    return NextResponse.json({ success: false, error: "Failed to generate invoice PDF." }, { status: 500 });
  }
}
