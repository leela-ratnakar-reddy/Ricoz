import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getDb } from "@/lib/admin/db";
import {
  isMissingSchemaError,
  pendingMigrationReadResponse,
  pendingMigrationWriteResponse,
  requireUserSession,
} from "@/lib/marketplace/dbHelper";
import { calculateInvoiceTotals, getPaymentProviderStatus } from "@/lib/marketplace/payments";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/invoices
 * Returns invoices and provider readiness status for authenticated participant.
 */
export async function GET() {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  const providerStatus = getPaymentProviderStatus();
  const db = getDb();
  try {
    const invoices = (await db.prepare(`
      SELECT i.*, p.title as project_title, cu.full_name as company_name, tu.full_name as talent_name
      FROM marketplace_invoices i
      JOIN marketplace_projects p ON i.marketplace_project_id = p.id
      JOIN user_profiles cu ON i.company_user_id = cu.id
      JOIN user_profiles tu ON i.talent_user_id = tu.id
      WHERE i.company_user_id = ? OR i.talent_user_id = ?
      ORDER BY i.created_at DESC
    `).all(auth.session.userId, auth.session.userId)) as any[];

    return NextResponse.json({
      success: true,
      invoices,
      providerStatus,
    });
  } catch (err) {
    if (isMissingSchemaError(err)) {
      return NextResponse.json({
        success: true,
        invoices: [],
        providerStatus,
        pendingMigration: true,
      });
    }
    console.error("GET /api/user/invoices error:", err);
    return NextResponse.json({ success: false, error: "Failed to load invoices." }, { status: 500 });
  }
}

/**
 * POST /api/user/invoices
 * Creates a new invoice associated with a project & optional milestone,
 * or initiates a verified payment checkout session when a payment provider is configured.
 * Strictly never fabricates paid statuses.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const { action = "create_invoice" } = body;
    const db = getDb();

    if (action === "initiate_checkout") {
      if (auth.session.accountType !== "company") {
        return NextResponse.json({ success: false, error: "Only the client company can initiate invoice payment." }, { status: 403 });
      }
      const { invoiceId, idempotencyKey } = body;
      if (!invoiceId || !idempotencyKey) {
        return NextResponse.json({ success: false, error: "invoiceId and idempotencyKey are required." }, { status: 400 });
      }

      const providerStatus = getPaymentProviderStatus();
      if (!providerStatus.configured) {
        return NextResponse.json(
          {
            success: false,
            providerConfigured: false,
            error:
              "No live payment gateway credentials are configured on the server (STRIPE_SECRET_KEY or RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET). Payment execution cannot be simulated.",
          },
          { status: 503 }
        );
      }

      try {
        const inv = (await db.prepare("SELECT * FROM marketplace_invoices WHERE id = ?").get(invoiceId)) as any;
        if (!inv || inv.company_user_id !== auth.session.userId) {
          return NextResponse.json({ success: false, error: "Invoice not found or unauthorized." }, { status: 403 });
        }
        if (inv.status === "paid" || inv.status === "cancelled") {
          return NextResponse.json({ success: false, error: `Invoice is already ${inv.status}.` }, { status: 400 });
        }

        const existingTx = await db.prepare("SELECT * FROM payment_transactions WHERE idempotency_key = ?").get(idempotencyKey);
        if (existingTx) {
          return NextResponse.json({ success: true, transaction: existingTx, idempotentReplay: true });
        }

        const txId = crypto.randomUUID();
        let checkoutUrl: string | null = null;
        let providerRef: string | null = null;

        if (providerStatus.activeProvider === "stripe" && process.env.STRIPE_SECRET_KEY) {
          const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://ricoz-six.vercel.app";
          const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
              "Content-Type": "application/x-www-form-urlencoded",
              "Idempotency-Key": String(idempotencyKey),
            },
            body: new URLSearchParams({
              mode: "payment",
              "line_items[0][price_data][currency]": String(inv.currency || "usd").toLowerCase(),
              "line_items[0][price_data][product_data][name]": `Invoice ${inv.invoice_number}`,
              "line_items[0][price_data][unit_amount]": String(Math.round(Number(inv.total_amount) * 100)),
              "line_items[0][quantity]": "1",
              success_url: `${siteUrl}/dashboard/company/workspace?payment=pending_webhook`,
              cancel_url: `${siteUrl}/dashboard/company/workspace?payment=cancelled`,
              "metadata[invoice_id]": inv.id,
            }),
          });
          const stripeData = await stripeRes.json();
          if (!stripeRes.ok) {
            return NextResponse.json({ success: false, error: stripeData?.error?.message || "Stripe checkout creation failed." }, { status: 502 });
          }
          checkoutUrl = stripeData.url;
          providerRef = stripeData.id;
        }

        await db.prepare(`
          INSERT INTO payment_transactions (
            id, invoice_id, provider, provider_reference, amount, currency, status, idempotency_key, webhook_verified, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'processing', ?, FALSE, NOW(), NOW())
        `).run(txId, inv.id, providerStatus.activeProvider, providerRef, inv.total_amount, inv.currency, String(idempotencyKey));

        await db.prepare("UPDATE marketplace_invoices SET status = 'processing', updated_at = NOW() WHERE id = ?").run(inv.id);

        return NextResponse.json({
          success: true,
          transactionId: txId,
          provider: providerStatus.activeProvider,
          checkoutUrl,
          note: "Payment awaiting verified provider webhook confirmation.",
        });
      } catch (err) {
        if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Payment transactions");
        throw err;
      }
    }

    // CREATE INVOICE (Project participant)
    const {
      marketplaceProjectId,
      milestoneId = null,
      lineItems = [],
      taxRate = 0,
      currency = "USD",
      dueDate = null,
      idempotencyKey = crypto.randomUUID(),
    } = body;

    if (!marketplaceProjectId || !Array.isArray(lineItems) || lineItems.length === 0) {
      return NextResponse.json(
        { success: false, error: "marketplaceProjectId and at least one line item are required." },
        { status: 400 }
      );
    }

    try {
      const project = (await db
        .prepare("SELECT * FROM marketplace_projects WHERE id = ?")
        .get(marketplaceProjectId)) as any;

      if (!project || (project.company_user_id !== auth.session.userId && project.talent_user_id !== auth.session.userId)) {
        return NextResponse.json({ success: false, error: "Project not found or unauthorized." }, { status: 403 });
      }

      const totals = calculateInvoiceTotals(lineItems, Number(taxRate));
      if (totals.totalAmount <= 0) {
        return NextResponse.json({ success: false, error: "Invoice total must be greater than zero." }, { status: 400 });
      }

      const invoiceId = crypto.randomUUID();
      const invoiceNumber = `KRF-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

      await db.prepare(`
        INSERT INTO marketplace_invoices (
          id, invoice_number, marketplace_project_id, milestone_id,
          company_user_id, talent_user_id, line_items, subtotal, tax_rate, tax_amount, total_amount,
          currency, status, due_date, idempotency_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, 'pending', ?, ?, NOW(), NOW())
      `).run(
        invoiceId,
        invoiceNumber,
        marketplaceProjectId,
        milestoneId || null,
        project.company_user_id,
        project.talent_user_id,
        JSON.stringify(totals.cleanItems),
        totals.subtotal,
        totals.taxRate,
        totals.taxAmount,
        totals.totalAmount,
        String(currency || "USD").toUpperCase(),
        dueDate || null,
        String(idempotencyKey)
      );

      await dispatchNotification({
        userId: project.company_user_id,
        title: `New Invoice ${invoiceNumber}`,
        message: `Invoice for ${currency} ${totals.totalAmount.toFixed(2)} created on "${project.title}".`,
        type: "invoice",
        link: "/dashboard/company/workspace",
        sendEmail: true,
      });

      return NextResponse.json({ success: true, invoiceId, invoiceNumber, ...totals }, { status: 201 });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Marketplace invoices");
      throw err;
    }
  } catch (error) {
    console.error("POST /api/user/invoices error:", error);
    return NextResponse.json({ success: false, error: "Failed to process invoice request." }, { status: 500 });
  }
}

/**
 * PATCH /api/user/invoices
 * Permits authorized issuer/company to cancel an unpaid pending invoice.
 * Paid invoices cannot be silently edited or deleted.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireUserSession();
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const { invoiceId, action } = await req.json();
    if (!invoiceId || action !== "cancel") {
      return NextResponse.json({ success: false, error: "Valid invoiceId and action='cancel' required." }, { status: 400 });
    }

    const db = getDb();
    try {
      const inv = (await db.prepare("SELECT * FROM marketplace_invoices WHERE id = ?").get(invoiceId)) as any;
      if (!inv || (inv.company_user_id !== auth.session.userId && inv.talent_user_id !== auth.session.userId)) {
        return NextResponse.json({ success: false, error: "Invoice not found or unauthorized." }, { status: 403 });
      }
      if (inv.status !== "pending") {
        return NextResponse.json({ success: false, error: `Only pending invoices may be cancelled (current status: ${inv.status}).` }, { status: 400 });
      }

      await db.prepare("UPDATE marketplace_invoices SET status = 'cancelled', updated_at = NOW() WHERE id = ?").run(invoiceId);
      return NextResponse.json({ success: true, status: "cancelled" });
    } catch (err) {
      if (isMissingSchemaError(err)) return pendingMigrationWriteResponse("Marketplace invoices");
      throw err;
    }
  } catch (error) {
    console.error("PATCH /api/user/invoices error:", error);
    return NextResponse.json({ success: false, error: "Failed to update invoice." }, { status: 500 });
  }
}
