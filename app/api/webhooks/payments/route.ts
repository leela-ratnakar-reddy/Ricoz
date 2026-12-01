import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/admin/db";
import { verifyRazorpayWebhookSignature, verifyStripeWebhookSignature } from "@/lib/marketplace/payments";
import { dispatchNotification } from "@/lib/marketplace/notifications";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/payments
 * Verifies Stripe or Razorpay webhooks cryptographically server-side.
 * Never updates invoice payment state without valid HMAC signature verification.
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const stripeSig = req.headers.get("stripe-signature");
    const razorpaySig = req.headers.get("x-razorpay-signature");

    let verifiedProvider: "stripe" | "razorpay" | null = null;
    if (stripeSig && process.env.STRIPE_WEBHOOK_SECRET) {
      if (verifyStripeWebhookSignature(rawBody, stripeSig, process.env.STRIPE_WEBHOOK_SECRET)) {
        verifiedProvider = "stripe";
      }
    } else if (razorpaySig && process.env.RAZORPAY_WEBHOOK_SECRET) {
      if (verifyRazorpayWebhookSignature(rawBody, razorpaySig, process.env.RAZORPAY_WEBHOOK_SECRET)) {
        verifiedProvider = "razorpay";
      }
    }

    if (!verifiedProvider) {
      return NextResponse.json({ success: false, error: "Invalid or unconfigured webhook signature." }, { status: 401 });
    }

    const event = JSON.parse(rawBody);
    const db = getDb();

    if (verifiedProvider === "stripe" && event.type === "checkout.session.completed") {
      const invoiceId = event.data?.object?.metadata?.invoice_id;
      const providerRef = event.data?.object?.id;
      if (invoiceId) {
        await db.prepare(`
          UPDATE marketplace_invoices SET status = 'paid', paid_at = NOW(), updated_at = NOW() WHERE id = ?
        `).run(invoiceId);

        await db.prepare(`
          UPDATE payment_transactions SET status = 'paid', webhook_verified = TRUE, updated_at = NOW()
          WHERE invoice_id = ? OR provider_reference = ?
        `).run(invoiceId, providerRef || "");

        const inv = (await db.prepare("SELECT company_user_id, talent_user_id, invoice_number FROM marketplace_invoices WHERE id = ?").get(invoiceId)) as any;
        if (inv) {
          await dispatchNotification({
            userId: inv.talent_user_id,
            title: `Payment Confirmed (${inv.invoice_number})`,
            message: `Provider confirmed payment for invoice ${inv.invoice_number}.`,
            type: "payment",
            link: "/dashboard/designer/workspace",
            sendEmail: true,
          });
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("POST /api/webhooks/payments error:", error);
    return NextResponse.json({ success: false, error: "Webhook processing error." }, { status: 400 });
  }
}
