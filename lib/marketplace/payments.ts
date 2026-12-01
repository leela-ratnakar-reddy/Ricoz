import crypto from "node:crypto";

export interface PaymentProviderStatus {
  configured: boolean;
  activeProvider: "stripe" | "razorpay" | "unconfigured";
  stripeConfigured: boolean;
  razorpayConfigured: boolean;
  supportedCurrencies: string[];
  escrowDisclaimer: string;
}

export function getPaymentProviderStatus(): PaymentProviderStatus {
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  const razorpayKeyId = process.env.RAZORPAY_KEY_ID?.trim();
  const razorpaySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  const stripeConfigured = Boolean(stripeKey && stripeKey.length > 8);
  const razorpayConfigured = Boolean(razorpayKeyId && razorpaySecret);

  const activeProvider: "stripe" | "razorpay" | "unconfigured" = stripeConfigured
    ? "stripe"
    : razorpayConfigured
    ? "razorpay"
    : "unconfigured";

  return {
    configured: stripeConfigured || razorpayConfigured,
    activeProvider,
    stripeConfigured,
    razorpayConfigured,
    supportedCurrencies: ["USD", "EUR", "GBP", "INR"],
    escrowDisclaimer:
      "KRAFTYN records invoice schedules and payment provider references. Funds settlement requires verified Stripe or Razorpay Connect merchant onboarding; KRAFTYN does not directly hold customer funds without licensed payment processor agreements.",
  };
}

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export function calculateInvoiceTotals(items: InvoiceLineItem[], taxRatePercent: number) {
  const cleanItems = items.map((item) => ({
    description: String(item.description || "Deliverable").slice(0, 240),
    quantity: Math.max(0, Number(item.quantity) || 0),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
  }));

  const subtotal = Number(
    cleanItems.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0).toFixed(2)
  );
  const clampedTaxRate = Math.min(Math.max(Number(taxRatePercent) || 0, 0), 50);
  const taxAmount = Number(((subtotal * clampedTaxRate) / 100).toFixed(2));
  const totalAmount = Number((subtotal + taxAmount).toFixed(2));

  return {
    cleanItems,
    subtotal,
    taxRate: clampedTaxRate,
    taxAmount,
    totalAmount,
  };
}

/**
 * Verifies Stripe v1 HMAC-SHA256 webhook signature header cleanly.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((kv) => {
      const [k, v] = kv.split("=");
      return [k?.trim(), v?.trim()];
    })
  );
  const timestamp = parts["t"];
  const sig = parts["v1"];
  if (!timestamp || !sig) return false;

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Verifies Razorpay HMAC-SHA256 webhook signature header cleanly.
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const sigBuf = Buffer.from(signatureHeader, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}
